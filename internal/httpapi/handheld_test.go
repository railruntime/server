// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/layout"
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
	check(t, h, "handheld-fleet", "", 400)
	check(t, h, path+"&consist=test", "", 400)
	check(t, h, path, "", 200)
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
	call("GET", "speed-calibration", key, 401)
	units := parse[[]matchingUnit](t, check(t, h, "speed-calibration", "", 200))
	if len(units) != 2 || units[0].Calibration.Curve[1] != 50 {
		t.Fatal(units)
	}
	calibrationPath := "speed-calibration/" + a
	settings := `{"revision":1,"calibration":{"minimum":6,"curve":[18,39,65,90],"forward":5,"reverse":-10}}`
	for _, bad := range []string{"18,4,65,90", "0,20,70,100", "25,50,75", "30,50,80,101"} {
		checkMethod(t, h, "PUT", calibrationPath, strings.Replace(settings, "18,39,65,90", bad, 1), 400)
	}
	checkMethod(t, h, "PUT", calibrationPath, settings, 200)
	checkMethod(t, h, "PUT", calibrationPath, settings, 409)
	units = parse[[]matchingUnit](t, check(t, h, "speed-calibration", "", 200))
	for _, u := range units {
		if u.ID == a && (u.Revision != 2 || u.Calibration.Minimum != 6) {
			t.Fatal(u)
		}
	}
	if _, err := db.Exec(t.Context(), `UPDATE equipment SET throttle_performance='{"maximum":40,"braking":20,"acceleration":5,"momentum":true}' WHERE id=$1`, b); err != nil {
		t.Fatal(err)
	}
	out := parse[struct {
		Format      string
		Locomotives []fleetEntry
	}](t, check(t, h, path, "", 200))
	l := out.Locomotives
	if out.Format != "railruntime.handheld.v1" || len(l) != 2 || l[0].ID != b || l[0].Performance.Maximum != 40 || l[1].Performance.Maximum != 100 || l[1].Calibration == nil || l[1].Calibration.Reverse != -10 || l[0].Calibration != nil || l[1].Number != "001" || len(l[1].Profile) != 8 {
		t.Fatal(out)
	}
	car := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Boxcar","roadNumber":"15"}`, 201))
	group := parse[layout.Consist](t, check(t, h, "consists", fmt.Sprintf(`{"name":"Local","members":[%q,%q,%q],"drive":{%q:{"reversed":true,"trim":-8}},"revision":1}`, b, car.ID, a, a), 201))
	unitPath := path + "&consist=" + group.ID
	groupDoc := parse[struct {
		Format      string
		Locomotives []fleetEntry
	}](t, check(t, h, unitPath, "", 200))
	if groupDoc.Format != "railruntime.consist.v1" || len(groupDoc.Locomotives) != 2 || !groupDoc.Locomotives[1].Reversed || groupDoc.Locomotives[1].Trim != -8 {
		t.Fatal(groupDoc)
	}
	check(t, h, "handheld-fleet?id="+a+"&id="+b+"&consist="+group.ID, "", 409)
	check(t, h, path+"&consist=missing", "", 409)
	call("GET", unitPath, key, 200)
	if _, err := db.Exec(t.Context(), "UPDATE equipment SET out_of_service=true WHERE id=$1", a); err != nil {
		t.Fatal(err)
	}
	check(t, h, path, "", 409)
	check(t, h, unitPath, "", 409)
}
