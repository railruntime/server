package httpapi

import (
	"github.com/railruntime/server/internal/activity"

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

// The environment password is reserved for the built-in administrator. Sessions are process-local and expire on restart.
func New(s roster.Store, assets http.Handler, password string) *Server {
	server := &Server{observations: make(chan trainObservation, 256), history: make(chan historyEvent, 256), clients: make(map[chan string]bool)}
	server.simulator.Record = func(ids []string, actor, message string) { server.enqueueHistory(ids, "Layout", actor, message) }
	if len(password) < 16 {
		panic("operator password must contain at least 16 bytes")
	}
	expected := sha256.Sum256([]byte(password))
	app := server.routes(s, assets)
	var mu sync.Mutex
	// Serialize credential checks with account edits without blocking session reads.
	var credentials sync.Mutex
	sessions := make(map[string]session)
	var failures int
	var window time.Time
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/api/health" {
			app.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/api/session" && r.Method == "POST" {
			var input struct{ Username, Password string }
			if !decode(w, r, &input) {
				return
			}
			credentials.Lock()
			defer credentials.Unlock()
			now := time.Now()
			if now.After(window) {
				window = now.Add(time.Minute)
				failures = 0
			}
			if failures >= 10 {
				send(w, 429, "Too many attempts. Try again in a minute.")
				return
			}
			identity, ok, err := authenticate(s, r, strings.ToLower(strings.TrimSpace(input.Username)), input.Password, expected)
			if err != nil {
				send(w, 503, "Sign-in unavailable.")
				return
			}
			if !ok {
				failures++
				send(w, 401, "Incorrect password.")
				return
			}
			mu.Lock()
			defer mu.Unlock()
			for token, login := range sessions {
				if !login.expiry.After(now) {
					close(login.revoked)
					delete(sessions, token)
				}
			}
			token := rand.Text()
			sessions[token] = session{identity: identity, expiry: now.Add(12 * time.Hour), revoked: make(chan struct{})}
			http.SetCookie(w, cookie(token, 43200, r.TLS != nil))
			send(w, 200, "Signed in")
			return
		}
		if r.URL.Path == "/api/hub-peer" && r.Method == http.MethodPost {
			server.hubPeer(w, r)
			return
		}
		// Handheld refresh is read-only and never creates a browser session.
		if r.URL.Path == "/api/handheld-fleet" && r.Method == http.MethodGet && server.HandheldKey != "" &&
			subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+server.HandheldKey)) == 1 {
			handheldFleet(s, w, r)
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
		if r.URL.Path == "/api/session" && r.Method == "GET" {
			send(w, 200, login.identity)
			return
		}
		r = r.WithContext(activity.WithActor(r.Context(), login.identity.Username))
		if r.URL.Path == "/api/rfid" || strings.HasPrefix(r.URL.Path, "/api/rfid/") {
			server.rfidRequest(s, w, r, login.identity.Role)
			return
		}
		if r.URL.Path == "/api/bench" || r.URL.Path == "/api/devices" {
			if login.identity.Role != "admin" {
				send(w, 403, "Administrator required.")
				return
			}
			server.benchRequest(s, w, r)
			return
		}
		if r.URL.Path == "/api/activity" {
			if login.identity.Role != "admin" {
				send(w, 403, "Administrator required.")
				return
			}
			listActivity(s, w, r)
			return
		}
		if r.URL.Path == "/api/accounts" {
			if login.identity.Role != "admin" {
				send(w, 403, "Administrator required.")
				return
			}
			credentials.Lock()
			defer credentials.Unlock()
			manageAccounts(s, w, r, func(name string) {
				mu.Lock()
				defer mu.Unlock()
				for token, active := range sessions {
					if active.identity.Username == name {
						close(active.revoked)
						delete(sessions, token)
					}
				}
				server.publish("activity")
			})
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" && login.identity.Role != "admin" {
			if login.identity.Role != "operator" || r.URL.Path == "/api/layout/hub" || r.URL.Path == "/api/railroad" || strings.HasPrefix(r.URL.Path, "/api/economies") || strings.HasPrefix(r.URL.Path, "/api/sites") || strings.HasPrefix(r.URL.Path, "/api/layouts") {
				send(w, 403, "Permission denied.")
				return
			}
		}

		if r.URL.Path == "/api/preset-import" || r.URL.Path == "/api/preset-import/preview" {
			if login.identity.Role != "admin" && login.identity.Role != "operator" {
				send(w, 403, "Operator required.")
				return
			}
			importPresets(s, w, r, r.URL.Path == "/api/preset-import/preview")
			return
		}
		if r.URL.Path == "/api/decoder-consists" || r.URL.Path == "/api/locomotives/history" || r.URL.Path == "/api/locomotives/live" || r.URL.Path == "/api/decoder-cabs" || r.URL.Path == "/api/function-templates" || r.URL.Path == "/api/driving-templates" {
			if login.identity.Role != "admin" && login.identity.Role != "operator" {
				send(w, 403, "Operator required.")
				return
			}
			if r.URL.Path == "/api/decoder-consists" {
				server.groupRequest(s, w, r, c.Value)
				return
			}
			if r.URL.Path == "/api/locomotives/history" {
				listHistory(s, w, r)
				return
			}
			if r.URL.Path == "/api/locomotives/live" {
				server.liveLocomotives(s, w, r)
				return
			}
			if r.URL.Path == "/api/driving-templates" {
				drivingTemplates(s, w, r)
				return
			}
			if r.URL.Path == "/api/function-templates" {
				functionTemplates(s, w, r)
				return
			}
			server.decoderRequest(s, w, r, c.Value)
			return
		}
		if r.URL.Path == "/api/throttle/live" {
			if r.Method != "GET" {
				w.Header().Set("Allow", "GET")
				send(w, 405, "Use GET")
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			send(w, 200, server.simulator.Live())
			return
		}
		if r.URL.Path == "/api/throttle/place" {
			server.placeCab(s, w, r, login)
			return
		}
		if r.URL.Path == "/api/throttle" {
			server.throttleRequest(s, w, r, login)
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
