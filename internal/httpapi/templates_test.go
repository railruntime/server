// SPDX-License-Identifier: AGPL-3.0-only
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

func TestFunctionTemplates(t *testing.T) {
	db, _ := database(t)()
	defer db.Close()
	start := func() *Server { return New(roster.Store{DB: db}, http.NotFoundHandler(), "railruntime-test-only") }
	app := start()
	call := func(c *http.Cookie, method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		if c != nil {
			req.AddCookie(c)
		}
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		app.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s got %d expected %d: %s", method, path, w.Code, status, w.Body)
		}
		return w
	}
	login := func(body string) *http.Cookie { return call(nil, "POST", "session", body, 200).Result().Cookies()[0] }
	admin := login(`{"password":"railruntime-test-only"}`)
	call(admin, "POST", "railroad", `{"name":"Valley"}`, 201)
	call(admin, "POST", "accounts", `{"username":"casey","role":"operator","password":"a-test-password-only"}`, 201)
	const credentials = `{"username":"casey","password":"a-test-password-only"}`
	op := login(credentials)
	const library = "function-templates"
	templates := func(c *http.Cookie) []throttle.Template {
		return parse[[]throttle.Template](t, call(c, "GET", library, "", 200).Body.Bytes())
	}
	builtins := templates(op)
	if len(builtins) != 4 {
		t.Fatal(builtins)
	}
	for _, preset := range builtins {
		if preset.ID != "" || preset.Profile.Validate() != nil {
			t.Fatal(preset)
		}
	}
	encode := func(x throttle.Template) string {
		data, err := json.Marshal(x)
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	call(op, "DELETE", library, encode(builtins[1]), 400)
	call(op, "POST", library, encode(builtins[1]), 409)
	call(op, "POST", library, `{"name":"Short","profile":[]}`, 400)
	custom := builtins[2]
	custom.Name = "  Yard switcher "
	saved := parse[throttle.Template](t, call(op, "POST", library, encode(custom), 201).Body.Bytes())
	if saved.Name != "Yard switcher" || saved.Revision != 1 || saved.ID == "" {
		t.Fatal(saved)
	}
	custom.Name = "yard SWITCHER"
	call(op, "POST", library, encode(custom), 409)
	equipment := func(rev string, status int) {
		call(op, "POST", "equipment", `{"kind":"Locomotive","roadNumber":"1","functionTemplate":"`+saved.ID+":"+rev+`"}`, status)
	}
	equipment("1", 201)
	stale := encode(saved)
	saved.Profile[0].Label = "Front lamp"
	saved.Name = "Switcher"
	call(admin, "PUT", library, encode(saved), 200)
	equipment("1", 409)
	call(op, "PUT", library, stale, 409)
	call(op, "DELETE", library, stale, 409)
	app = start()
	admin = login(`{"password":"railruntime-test-only"}`)
	op = login(credentials)
	catalog := templates(op)
	if len(catalog) != 5 || catalog[4].Revision != 2 || catalog[4].Profile[0].Label != "Front lamp" || catalog[2].Profile[0].Label != "Headlight" {
		t.Fatal(catalog)
	}
	call(op, "DELETE", library, encode(catalog[4]), 200)
	equipment("2", 409)
	if len(templates(admin)) != 4 {
		t.Fatal("delete failed")
	}
}
