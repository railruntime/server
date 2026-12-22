package httpapi

import (
	"encoding/json"
	"fmt"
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
	call("POST", "equipment", `{"roadNumber":"9","kind":"Hopper","functionTemplate":"preset:Steam"}`, 400)
	call("POST", "equipment", `{"roadNumber":"9","kind":"Locomotive","functionTemplate":"preset:Missing"}`, 400)
	presets := parse[[]throttle.PerformancePreset](t, call("GET", "performance-presets", "", 200).Body.Bytes())
	if len(presets) != 5 {
		t.Fatal(presets)
	}
	for _, preset := range presets {
		if err := preset.Performance.Validate(); err != nil {
			t.Fatal(preset)
		}
	}
	call("POST", "equipment", `{"roadNumber":"9","kind":"Hopper","performancePreset":"steam"}`, 400)
	call("POST", "equipment", `{"roadNumber":"9","kind":"Locomotive","performancePreset":"unknown"}`, 400)
	item := parse[roster.Equipment](t, call("POST", "equipment", `{"roadNumber":"9","kind":"Locomotive","functionTemplate":"preset:Diesel","performancePreset":"switcher"}`, 201).Body.Bytes())
	route := "equipment/" + item.ID
	cab := "throttle?id=" + item.ID
	state := func() throttle.State { return parse[throttle.State](t, call("GET", cab, "", 200).Body.Bytes()) }
	if state().Performance.Maximum != 40 || !state().Performance.Momentum || state().Profile[2].Label != "Horn" || item.ProfileVersion == "" {
		t.Fatal(item)
	}
	edit := func(version, template string, status int) *httptest.ResponseRecorder {
		return call("PUT", route, fmt.Sprintf(`{"roadNumber":"10","kind":"Locomotive","functionTemplate":%q,"profileVersion":%q}`, template, version), status)
	}
	performance := func(version, preset string, status int) *httptest.ResponseRecorder {
		return call("PUT", route, fmt.Sprintf(`{"roadNumber":"10","kind":"Locomotive","performancePreset":%q,"profileVersion":%q}`, preset, version), status)
	}
	call("POST", cab, `{"action":"take"}`, 200)
	performance(item.ProfileVersion, "steam", 409)
	edit(item.ProfileVersion, "preset:Steam", 409)
	if got := parse[roster.Roster](t, call("GET", "roster", "", 200).Body.Bytes()).Equipment[0]; got.Number != "9" {
		t.Fatal("partial edit", got)
	}
	call("POST", cab, fmt.Sprintf(`{"action":"release","revision":%d}`, state().Revision), 200)
	next := parse[roster.Equipment](t, edit(item.ProfileVersion, "preset:Steam", 200).Body.Bytes())
	if state().Performance.Maximum != 40 || state().Profile[5].Label != "Chuff" {
		t.Fatal("cached cab not updated")
	}
	edit(item.ProfileVersion, "preset:Passenger", 409)
	next = parse[roster.Equipment](t, edit(next.ProfileVersion, "", 200).Body.Bytes())
	if _, err := db.Exec(t.Context(), "INSERT INTO bench_pairing(device) VALUES('offline')"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(t.Context(), "INSERT INTO bench_binding(device,equipment_id) VALUES('offline',$1)", item.ID); err != nil {
		t.Fatal(err)
	}
	edit(next.ProfileVersion, "preset:Passenger", 409)
	// A simulator-only change can proceed with an offline hardware binding.
	changed := parse[roster.Equipment](t, performance(next.ProfileVersion, "steam", 200).Body.Bytes())
	if state().Performance.Maximum != 75 || state().Profile[5].Label != "Chuff" || changed.ProfileVersion == next.ProfileVersion {
		t.Fatal(state())
	}
	performance(next.ProfileVersion, "default", 409)
	start()
	if state().Performance.Acceleration != 5 || state().Performance.Braking != 10 {
		t.Fatal(state())
	}
	performance(changed.ProfileVersion, "default", 200)
	if state().Performance != throttle.DefaultPerformance() {
		t.Fatal("default reset failed")
	}
	if state().Profile[5].Label != "Chuff" {
		t.Fatal("profile lost after restart")
	}
	call("DELETE", route, "{}", 200)
	a, b := create("1"), create("2")
	p := throttle.DefaultProfile()
	p[4] = throttle.Function{Label: "Lamp", Output: 8, Behavior: "alternate", Partner: 7, Brightness: 60, IntervalMs: 350, Enabled: true, Pulse: true, PulseMs: 2200}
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
	first, second := strings.TrimPrefix(a, "throttle?id="), strings.TrimPrefix(b, "throttle?id=")
	car := parse[struct{ ID string }](t, call("POST", "equipment", `{"kind":"Hopper","roadNumber":"3"}`, 201).Body.Bytes()).ID
	createTrain := func(trim int, status int) *httptest.ResponseRecorder {
		return call("POST", "consists", fmt.Sprintf(`{"name":"Local","members":[%q,%q,%q],"drive":{%q:{"trim":%d,"reversed":true}}}`, first, car, second, second, trim), status)
	}
	createTrain(21, 400)
	train := parse[struct{ ID string }](t, createTrain(-10, 201).Body.Bytes())
	path := "throttle?id=consist:" + train.ID
	act := func(path, action string, status int) {
		call("POST", path, fmt.Sprintf(`{"action":%q,"revision":%d,"speed":50}`, action, read(path).Revision), status)
	}
	act(a, "take", 200)
	act(path, "take", 409)
	act(b, "take", 200)
	act(a, "release", 200)
	act(b, "release", 200)
	act(path, "take", 200)
	act(b, "take", 409)
	act(path, "speed", 200)
	if s := read(path); len(s.Units) != 2 || s.Units[1].Target != 45 || !s.Units[1].Reverse || s.Performance.Maximum != 65 || !s.Performance.Momentum {
		t.Fatal(s)
	}
	if s := read(b); s.Target != 45 || s.Mine || s.Owner == "" || !s.Reverse {
		t.Fatal(s)
	}
	live := func() map[string]throttle.Reading {
		w := call("GET", "throttle/live", "", 200)
		if strings.Contains(w.Body.String(), "1234567890abcdef") || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("unsafe monitor response")
		}
		return parse[map[string]throttle.Reading](t, w.Body.Bytes())
	}
	group := "consist:" + train.ID
	if rows := live(); len(rows) != 1 || rows[group].Owner != "admin" || len(rows[group].Units) != 2 || rows[group].Units[1].Target != 45 || !rows[group].Units[1].Reverse {
		t.Fatal(rows)
	}
	act(b, "emergency", 200)
	if row := live()[group]; !row.Emergency || row.Target != 0 || row.Speed != 0 {
		t.Fatal(row)
	}
	if s := read(path); !s.Emergency || s.Target != 0 || s.Speed != 0 {
		t.Fatal(s)
	}
	act(path, "reset", 200)
	act(path, "release", 200)
	if rows := live(); len(rows) != 2 || rows[first].Owner != "" || rows[second].Owner != "" {
		t.Fatal(rows)
	}
	act(path, "take", 200)
	act(path, "speed", 200)
	call("PUT", "consists/"+train.ID, fmt.Sprintf(`{"name":"Updated","members":[%q,%q],"revision":1}`, first, second), 200)
	if s := read(b); s.Owner != "" || s.Speed != 0 || s.Target != 0 {
		t.Fatal(s)
	}
	act(path, "take", 200)
	act(path, "speed", 200)
	call("DELETE", "consists/"+train.ID+"?revision=2", "", 200)
	if s := read(a); s.Owner != "" || s.Speed != 0 || s.Target != 0 {
		t.Fatal(s)
	}
	act(b, "take", 200)
}
