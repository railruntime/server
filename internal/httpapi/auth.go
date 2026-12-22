package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"github.com/railruntime/server/internal/roster"
	"net/http"
	"strings"
	"sync"
	"time"
)

const sessionCookie = "rr_session"

// One local operator. Sessions are process-local and expire on restart.
func New(s roster.Store, assets http.Handler, password string) *Server {
	server := &Server{clients: make(map[chan string]struct{})}
	if len(password) < 16 {
		panic("operator password must contain at least 16 bytes")
	}
	expected := sha256.Sum256([]byte(password))
	app := routes(s, assets)
	var mu sync.Mutex
	sessions := make(map[string]session)
	var failures int
	var window time.Time
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/api/health" {
			app.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/api/session" && r.Method == "POST" {
			var input struct{ Password string }
			if !decode(w, r, &input) {
				return
			}
			actual := sha256.Sum256([]byte(input.Password))
			mu.Lock()
			defer mu.Unlock()
			now := time.Now()
			if now.After(window) {
				window = now.Add(time.Minute)
				failures = 0
			}
			if failures >= 10 {
				send(w, 429, "Too many attempts. Try again in a minute.")
				return
			}
			if subtle.ConstantTimeCompare(actual[:], expected[:]) != 1 {
				failures++
				send(w, 401, "Incorrect password.")
				return
			}
			failures = 0
			for token, login := range sessions {
				if !login.expiry.After(now) {
					close(login.revoked)
					delete(sessions, token)
				}
			}
			token := rand.Text()
			sessions[token] = session{expiry: now.Add(12 * time.Hour), revoked: make(chan struct{})}
			http.SetCookie(w, cookie(token, 43200, r.TLS != nil))
			send(w, 200, "Signed in")
			return
		}
		c, err := r.Cookie(sessionCookie)
		if err != nil {
			send(w, 401, "Sign in required.")
			return
		}
		mu.Lock()
		login, exists := sessions[c.Value]
		valid := exists && time.Now().Before(login.expiry)
		logout := r.URL.Path == "/api/session" && r.Method == "DELETE"
		if exists && (logout || !valid) {
			close(login.revoked)
			delete(sessions, c.Value)
		}
		mu.Unlock()
		if logout {
			http.SetCookie(w, cookie("", -1, r.TLS != nil))
			send(w, 200, "Signed out")
			return
		}
		if !valid {
			send(w, 401, "Sign in required.")
			return
		}
		if r.Method == "GET" && r.URL.Path == "/api/updates" {
			server.updates(w, r, login)
			return
		}
		switch r.Method {
		case "POST", "PUT", "DELETE":
			server.mutation(app, w, r)
		default:
			app.ServeHTTP(w, r)
		}
	})
	server.Handler = http.NewCrossOriginProtection().Handler(handler)
	return server
}
func cookie(value string, age int, secure bool) *http.Cookie {
	return &http.Cookie{Name: sessionCookie, Value: value, Path: "/api/", MaxAge: age, HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode}
}
