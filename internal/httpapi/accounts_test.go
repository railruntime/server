package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/activity"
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
	call(a, "GET", "activity", "", 403)
	call(nil, "GET", "bench", "", 401)
	call(a, "GET", "bench", "", 403)
	call(a, "GET", "devices", "", 403)
	call(nil, "POST", "preset-import", "{}", 401)
	call(a, "POST", "preset-import", "{}", 403)
	call(a, "POST", "preset-import/preview", "{}", 403)
	call(nil, "GET", "driving-templates", "", 401)
	call(a, "GET", "driving-templates", "", 403)
	call(a, "POST", "driving-templates", "{}", 403)
	call(nil, "GET", "function-templates", "", 401)
	call(a, "GET", "function-templates", "", 403)
	call(a, "POST", "function-templates", "{}", 403)
	call(nil, "POST", "decoder-consists", "{}", 401)
	call(a, "POST", "decoder-consists", "{}", 403)
	call(admin, "GET", "decoder-consists", "", 405)
	call(admin, "POST", "decoder-consists", "{}", 400)
	call(a, "GET", "locomotives/history", "", 403)
	call(nil, "GET", "locomotives/history", "", 401)
	call(admin, "GET", "locomotives/history?id=bad", "", 400)
	call(admin, "POST", "locomotives/history", "{}", 405)
	call(a, "GET", "locomotives/live", "", 403)
	call(nil, "GET", "locomotives/live", "", 401)
	call(admin, "GET", "locomotives/live", "", 200)
	call(admin, "POST", "locomotives/live", "{}", 405)
	call(a, "GET", "decoder-cabs", "", 403)
	call(a, "POST", "decoder-cabs", "{}", 403)
	call(nil, "GET", "decoder-cabs", "", 401)
	call(admin, "GET", "decoder-cabs", "", 400)
	call(admin, "GET", "devices", "", 200)
	call(admin, "PUT", "devices", `{"device":"removed","equipmentId":""}`, 409)
	call(admin, "GET", "bench", "", 200)
	call(a, "POST", "operating-sessions", `{"action":"start","name":"Viewer"}`, 403)
	call(a, "GET", "operating-sessions", "", 200)
	call(nil, "GET", "activity", "", 401)
	call(a, "POST", "equipment", "{}", 403)
	call(nil, "GET", "throttle/live", "", 401)
	call(a, "GET", "throttle/live", "", 200)
	call(a, "POST", "throttle/live", "{}", 403)
	call(admin, "POST", "throttle/live", "{}", 405)
	call(a, "GET", "layout/detection", "", 200)
	call(a, "PUT", "layout/detection", "{}", 403)
	call(a, "PUT", "layout/turnout", "{}", 403)
	call(a, "PUT", "layout/hub", "{}", 403)
	call(a, "PUT", "layout/route", "{}", 403)
	call(a, "PUT", "layout/train", "{}", 403)
	call(a, "POST", "throttle/place?id=77", "{}", 403)
	call(a, "POST", "throttle", `{"action":"request"}`, 403)
	call(a, "POST", "throttle", `{"action":"emergency"}`, 403)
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
	call(op, "POST", "economies", "{}", 403)
	call(op, "PUT", "layouts/main/economy", "{}", 403)
	call(op, "POST", "sites", `{"name":"West"}`, 403)
	call(op, "PUT", "layouts/main", "{}", 403)
	call(op, "PUT", "bench", "{}", 403)
	call(op, "PUT", "layout/hub", "{}", 403)
	call(op, "PUT", "accounts", create, 403)
	call(op, "GET", "activity", "", 403)
	yard := parse[layout.Location](t, call(op, "POST", "locations", `{"name":"Yard","kind":"Yard","x":1,"y":1}`, 201).Body.Bytes())
	car := parse[struct{ ID string }](t, call(op, "POST", "equipment", `{"kind":"Hopper","roadNumber":"31"}`, 201).Body.Bytes())
	call(op, "GET", "throttle?id="+car.ID, "", 409)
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
	call(admin, "GET", "activity?before=-1", "", 400)
	list := func(path string) []activity.Entry {
		return parse[[]activity.Entry](t, call(admin, "GET", "activity"+path, "", 200).Body.Bytes())
	}
	accounts := list("?area=Accounts&q=CASEY")
	if len(accounts) != 4 || accounts[0].Action != "Disabled" || accounts[1].Action != "Reset password" || accounts[2].Action != "Changed role" || accounts[3].Action != "Created" {
		t.Fatal(accounts)
	}
	all := list("")
	if len(all) != 8 {
		t.Fatal(all)
	}
	for _, entry := range all {
		if strings.Contains(entry.Subject, "password-only") || strings.Contains(entry.Subject, "replacement-password") {
			t.Fatal("credential leaked")
		}
	}
	if moves := list("?area=Movements&q=casey"); len(moves) != 1 || moves[0].Actor != "casey" || moves[0].Action != "Moved" {
		t.Fatal(moves)
	}
	if older := list(fmt.Sprintf("?before=%d", all[6].Seq)); len(older) != 1 || older[0].Subject != "Railroad · North Valley" {
		t.Fatal(older)
	}
	if _, err := db.Exec(t.Context(), "ALTER TABLE activity ADD CONSTRAINT reject_new_entries CHECK(false) NOT VALID"); err != nil {
		t.Fatal(err)
	}
	call(admin, "POST", "locations", `{"name":"Rejected","kind":"Yard","x":3,"y":1}`, 500)
	var n int
	if err := db.QueryRow(t.Context(), "SELECT count(*) FROM location WHERE name='Rejected'").Scan(&n); err != nil || n != 0 {
		t.Fatalf("activity failure did not roll back location: %d %v", n, err)
	}
}
