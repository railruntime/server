// SPDX-License-Identifier: AGPL-3.0-only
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
	const drives = "driving-templates"
	driving := func() []throttle.DrivingTemplate {
		return parse[[]throttle.DrivingTemplate](t, call(op, "GET", drives, "", 200).Body.Bytes())
	}
	defaults := driving()
	if len(defaults) != 5 {
		t.Fatal(defaults)
	}
	for _, d := range defaults {
		if d.Profile.Validate() != nil || d.Performance.Validate() != nil {
			t.Fatal(d)
		}
	}
	write := func(method string, d throttle.DrivingTemplate, status int) throttle.DrivingTemplate {
		data, err := json.Marshal(d)
		if err != nil {
			t.Fatal(err)
		}
		w := call(op, method, drives, string(data), status)
		if status >= 400 || method == "DELETE" {
			return throttle.DrivingTemplate{}
		}
		return parse[throttle.DrivingTemplate](t, w.Body.Bytes())
	}
	write("DELETE", defaults[0], 400)
	write("POST", throttle.DrivingTemplate{Name: "Invalid"}, 400)
	write("POST", throttle.DrivingTemplate{Name: "Broken slots", Performance: throttle.DefaultPerformance(), Profile: throttle.DefaultProfile()[:7]}, 400)
	write("POST", throttle.DrivingTemplate{Name: "Steam", Performance: throttle.DefaultPerformance()}, 409)
	customDrive := throttle.DrivingTemplate{Name: "Slow yard", Performance: throttle.Performance{Maximum: 31, Acceleration: 4, Braking: 22, Momentum: true}}
	yard := write("POST", customDrive, 201)
	write("POST", customDrive, 409)
	customDrive.Name = "Local 17"
	customDrive.Profile = throttle.DefaultProfile()
	customDrive.Profile[0].Label = "Lantern"
	combined := write("POST", customDrive, 201)
	if len(driving()) != 7 {
		t.Fatal(driving())
	}
	create := func(fields string, status int) roster.Equipment {
		w := call(op, "POST", "equipment", `{"kind":"Locomotive","roadNumber":"17",`+fields+"}", status)
		if status != 201 {
			return roster.Equipment{}
		}
		return parse[roster.Equipment](t, w.Body.Bytes())
	}
	create(`"locomotivePreset":"preset:diesel","functionTemplate":"preset:Steam"`, 400)
	create(`"locomotivePreset":"`+yard.ID+`:1"`, 400)
	create(`"performancePreset":"`+combined.ID+`:1"`, 400)
	create(`"locomotivePreset":"preset:passenger"`, 201)
	engine := create(`"locomotivePreset":"`+combined.ID+`:1"`, 201)
	create(`"performancePreset":"`+yard.ID+`:1","functionTemplate":"preset:Steam"`, 201)
	yard.Performance.Maximum = 34
	write("PUT", yard, 200)
	write("DELETE", yard, 409)
	create(`"performancePreset":"`+yard.ID+`:1"`, 409)
	wrongKind := combined
	wrongKind.Profile = nil
	write("PUT", wrongKind, 409)
	combined.Profile[0].Label = "New light"
	newer := write("PUT", combined, 200)
	write("PUT", combined, 409)
	write("DELETE", newer, 200)
	create(`"locomotivePreset":"`+combined.ID+`:2"`, 409)
	var slots throttle.Profile
	var perf throttle.Performance
	if err := db.QueryRow(t.Context(), "SELECT throttle_profile,throttle_performance FROM equipment WHERE id=$1", engine.ID).Scan(&slots, &perf); err != nil || slots[0].Label != "Lantern" || perf.Maximum != 31 {
		t.Fatal(err, slots, perf)
	}
	call(op, "PUT", "equipment/"+engine.ID, fmt.Sprintf(`{"kind":"Locomotive","roadNumber":"17","performancePreset":"%s:2","profileVersion":%q}`, yard.ID, engine.ProfileVersion), 200)
	if err := db.QueryRow(t.Context(), "SELECT throttle_profile,throttle_performance FROM equipment WHERE id=$1", engine.ID).Scan(&slots, &perf); err != nil || slots[0].Label != "Lantern" || perf.Maximum != 34 {
		t.Fatal(err, slots, perf)
	}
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
	if len(driving()) != 6 {
		t.Fatal("custom driving template lost on restart")
	}
	catalog := templates(op)
	if len(catalog) != 5 || catalog[4].Revision != 2 || catalog[4].Profile[0].Label != "Front lamp" || catalog[2].Profile[0].Label != "Headlight" {
		t.Fatal(catalog)
	}
	call(op, "DELETE", library, encode(catalog[4]), 200)
	equipment("2", 409)
	if len(templates(admin)) != 4 {
		t.Fatal("delete failed")
	}

	t.Run("portable preset import", func(t *testing.T) {
		const path = "preset-import"
		perf := throttle.DefaultPerformance()
		profile := throttle.Presets()[2].Profile
		file := presetFile{Format: "railruntime.presets", Version: 1, Presets: []portablePreset{
			{Name: "Imported lights", Profile: profile},
			{Name: "Imported yard", Performance: &perf},
			{Name: "Imported diesel", Performance: &perf, Profile: profile},
		}}
		payload := func() string {
			b, err := json.Marshal(file)
			if err != nil {
				t.Fatal(err)
			}
			return string(b)
		}
		beforeF, beforeD := len(templates(op)), len(driving())
		checkCounts := func(f, d int) {
			t.Helper()
			if len(templates(op)) != beforeF+f || len(driving()) != beforeD+d {
				t.Fatal("unexpected partial import")
			}
		}
		call(op, "POST", path+"/preview", payload(), 200)
		checkCounts(0, 0)
		call(op, "POST", path, strings.Replace(payload(), `"version":1`, `"version":2`, 1), 400)
		call(op, "POST", path, strings.Replace(payload(), `"name":`, `"id":"unexpected","name":`, 1), 400)
		file.Presets[2].Profile = profile[:7]
		call(op, "POST", path, payload(), 400)
		file.Presets[2].Profile = profile
		file.Presets[2].Name = "Steam"
		call(op, "POST", path, payload(), 409)
		file.Presets[2].Name = "IMPORTED YARD"
		call(op, "POST", path, payload(), 409)
		checkCounts(0, 0)
		file.Presets[2].Name = "Imported diesel"
		response := parse[[]throttle.DrivingTemplate](t, call(op, "POST", path, payload(), 201).Body.Bytes())
		if len(response) != 3 || response[0].ID == "" || response[1].Profile != nil || response[2].Revision != 1 || response[2].Profile[4].Partner != 8 {
			t.Fatal(response)
		}
		checkCounts(1, 2)
		file.Presets[0].Name = "Rollback lights"
		call(op, "POST", path, payload(), 409)
		checkCounts(1, 2)
	})
}
