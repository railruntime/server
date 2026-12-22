package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/layout"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/railruntime/server/internal/roster"
)

func TestAccounts(t *testing.T) {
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
			t.Fatalf("%s %s: got %d want %d %v", method, path, w.Code, status, w.Body)
		}
		return w
	}
	login := func(body string) *http.Cookie { return call(nil, "POST", "session", body, 200).Result().Cookies()[0] }
	const owner = `{"password":"railruntime-test-only"}`
	const user = `{"username":"casey","password":"a-test-password-only"}`
	admin := login(owner)
	call(admin, "POST", "railroad", `{"name":"North Valley"}`, 201)
	call(admin, "POST", "accounts", `{"username":"Admin","role":"viewer","password":"a-test-password-only"}`, 400)
	call(admin, "POST", "accounts", `{"username":"casey","role":"admin","password":"a-test-password-only"}`, 400)
	call(admin, "POST", "accounts", `{"username":"casey","role":"viewer","password":"short"}`, 400)
	const create = `{"username":"Casey","role":"viewer","password":"a-test-password-only"}`
	call(admin, "POST", "accounts", create, 201)
	call(admin, "POST", "accounts", create, 409)
	if got := call(admin, "GET", "accounts", "", 200).Body.String(); strings.TrimSpace(got) != `[{"username":"casey","role":"viewer","disabled":false}]` {
		t.Fatal(got)
	}
	a, b := login(user), login(user)
	call(a, "GET", "roster", "", 200)
	call(a, "GET", "accounts", "", 403)
	call(a, "POST", "equipment", "{}", 403)
	call(a, "PUT", "economy/inventory", "{}", 403)
	call(a, "DELETE", "consists/1", "", 403)
	call(admin, "PUT", "accounts", `{"username":"casey","role":"operator"}`, 200)
	for _, c := range []*http.Cookie{a, b} {
		call(c, "GET", "session", "", 401)
	}
	app = start()
	admin = login(owner)
	op := login(user)
	call(op, "PUT", "railroad", "{}", 403)
	call(op, "PUT", "accounts", create, 403)
	yard := parse[layout.Location](t, call(op, "POST", "locations", `{"name":"Yard","kind":"Yard","x":1,"y":1}`, 201).Body.Bytes())
	car := parse[struct{ ID string }](t, call(op, "POST", "equipment", `{"kind":"Hopper","roadNumber":"31"}`, 201).Body.Bytes())
	call(op, "POST", "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":%q,"revision":0,"recordedBy":"admin"}`, car.ID, yard.ID), 400)
	call(op, "POST", "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":%q,"revision":0}`, car.ID, yard.ID), 201)
	history := parse[[]layout.Movement](t, call(admin, "GET", "movements", "", 200).Body.Bytes())
	if len(history) != 1 || history[0].RecordedBy != "casey" {
		t.Fatal(history)
	}
	call(admin, "PUT", "accounts", `{"username":"casey","role":"operator","password":"replacement-password"}`, 200)
	call(op, "GET", "session", "", 401)
	call(nil, "POST", "session", user, 401)
	const replacement = `{"username":"casey","password":"replacement-password"}`
	op = login(replacement)
	call(admin, "PUT", "accounts", `{"username":"casey","role":"operator","disabled":true}`, 200)
	call(op, "GET", "roster", "", 401)
	call(nil, "POST", "session", replacement, 401)
}
