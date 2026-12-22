package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

func TestProfileRestart(t *testing.T) {
	db, _ := database(t)()
	defer db.Close()
	var app *Server
	var cookie *http.Cookie
	call := func(method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-RailRuntime-Controller", "1234567890abcdef")
		if cookie != nil {
			req.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		app.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return w
	}
	start := func() {
		app = New(roster.Store{DB: db}, http.NotFoundHandler(), "railruntime-test-only")
		cookie = call("POST", "session", `{"password":"railruntime-test-only"}`, 200).Result().Cookies()[0]
	}
	start()
	call("POST", "railroad", `{"name":"Valley"}`, 201)
	create := func(number string) string {
		return "throttle?id=" + parse[struct{ ID string }](t, call("POST", "equipment", `{"kind":"Locomotive","roadNumber":"`+number+`"}`, 201).Body.Bytes()).ID
	}
	a, b := create("1"), create("2")
	p := throttle.DefaultProfile()
	p[4] = throttle.Function{Label: "Steam", Enabled: true}
	body, err := json.Marshal(throttle.Command{Action: "configure", Profile: p, Revision: 1})
	if err != nil {
		t.Fatal(err)
	}
	call("POST", a, `{"action":"take"}`, 200)
	call("POST", a, string(body), 200)
	call("POST", a, `{"action":"smoke","revision":2}`, 200)
	call("POST", a, `{"action":"configure","revision":3,"performance":{"maximum":65,"acceleration":7,"braking":12,"momentum":true}}`, 200)
	start()
	read := func(path string) throttle.State {
		return parse[throttle.State](t, call("GET", path, "", 200).Body.Bytes())
	}
	if s := read(a); s.Performance.Maximum != 65 || !s.Performance.Momentum || s.Profile[4] != p[4] || s.Active[4] || s.Owner != "" {
		t.Fatal(s)
	}
	if read(b).Performance != throttle.DefaultPerformance() || read(b).Profile[4].Enabled {
		t.Fatal("profile leaked")
	}
}
