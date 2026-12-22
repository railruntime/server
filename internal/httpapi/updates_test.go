package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/railruntime/server/internal/roster"
)

func TestPendingUpdates(t *testing.T) {
	ch := make(chan string, 1)
	s := Server{clients: map[chan string]bool{ch: true}}
	other := make(chan string, 1)
	s.clients[other] = false
	s.publish("activity")
	if len(other) != 0 || len(ch) != 1 || <-ch != "activity" {
		t.Fatal("activity must only notify administrators")
	}
	for range 1000 {
		s.SimulationChanged()
	}
	if got := <-ch; got != "simulation" {
		t.Fatal(got)
	}
	s.publish("railroad")
	s.publish("freight")
	if got := <-ch; got != "all" {
		t.Fatal(got)
	}
}

func TestUpdates(t *testing.T) {
	db, _ := database(t)()
	defer db.Close()
	app := New(roster.Store{DB: db}, http.NotFoundHandler(), "railruntime-test-only")
	host := httptest.NewServer(app)
	defer host.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 6*time.Second)
	defer cancel()
	call := func(cookie *http.Cookie, method, path, body string, status int) *http.Response {
		req := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		if cookie != nil {
			req.AddCookie(cookie)
		}
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		app.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %d: %v", path, w.Code, w.Body)
		}
		return w.Result()
	}
	signIn := func() *http.Cookie {
		return call(nil, "POST", "session", `{"password":"railruntime-test-only"}`, 200).Cookies()[0]
	}
	first, second := signIn(), signIn()
	call(nil, "GET", "updates", "", 401)
	call(first, "GET", "updates", "", 403)
	dial := func(c *http.Cookie, origin string, status int) *websocket.Conn {
		conn, res, err := websocket.Dial(ctx, host.URL+"/api/updates", &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {c.String()}, "Origin": {origin}}})
		if res == nil || res.StatusCode != status || (status == 101 && err != nil) {
			t.Fatalf("dial: %v, %v", res, err)
		}
		return conn
	}
	dial(first, "https://example.invalid", 403)
	a, b := dial(first, host.URL, 101), dial(second, host.URL, 101)
	defer a.CloseNow()
	defer b.CloseNow()
	expect := func(c *websocket.Conn, want string) {
		t.Helper()
		_, v, err := c.Read(ctx)
		if err != nil || string(v) != want {
			t.Fatalf("want %s, got %q %v", want, v, err)
		}
	}
	expect(a, "all")
	expect(b, "all")
	call(first, "POST", "railroad", `{"name":""}`, 400)
	app.SimulationChanged()
	expect(a, "simulation")
	expect(b, "simulation")
	call(first, "POST", "railroad", `{"name":"Valley"}`, 201)
	expect(a, "railroad")
	expect(b, "railroad")
	call(first, "DELETE", "session", "", 200)
	if _, _, err := a.Read(ctx); err == nil || ctx.Err() != nil {
		t.Fatalf("socket stayed open after logout: %v", err)
	}
	app.SimulationChanged()
	expect(b, "simulation")
}
