// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"github.com/railruntime/server/internal/roster"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHandheldFleet(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	add := func(n string) string {
		return parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"`+n+`","reportingMark":"RR"}`, 201)).ID
	}
	a, b := add("001"), add("002")
	path := "handheld-fleet?id=" + b
	check(t, h, path, "", 400)
	check(t, h, path+"&id="+b, "", 409)
	path += "&id=" + a
	app := New(roster.Store{DB: db}, http.NotFoundHandler(), "railruntime-test-only")
	key := strings.Repeat("b", 64)
	call := func(method, route, token string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, "/api/"+route, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		app.ServeHTTP(w, req)
		if w.Code != want || w.Header().Get("Set-Cookie") != "" {
			t.Fatalf("%s %s got %d", method, route, w.Code)
		}
	}
	call("GET", path, key, 401)
	app.HandheldKey = key
	call("GET", path, "wrong", 401)
	call("GET", path, key, 200)
	call("POST", path, key, 401)
	call("GET", "roster", key, 401)
	if _, err := db.Exec(t.Context(), `UPDATE equipment SET throttle_performance='{"maximum":40,"braking":20,"acceleration":5,"momentum":true}' WHERE id=$1`, b); err != nil {
		t.Fatal(err)
	}
	out := parse[struct {
		Format      string
		Locomotives []fleetEntry
	}](t, check(t, h, path, "", 200))
	l := out.Locomotives
	if out.Format != "railruntime.handheld.v1" || len(l) != 2 || l[0].ID != b || l[0].Performance.Maximum != 40 || l[1].Performance.Maximum != 100 || l[1].Number != "001" || len(l[1].Profile) != 8 {
		t.Fatal(out)
	}
	if _, err := db.Exec(t.Context(), "UPDATE equipment SET out_of_service=true WHERE id=$1", a); err != nil {
		t.Fatal(err)
	}
	check(t, h, path, "", 409)
}
