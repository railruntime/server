// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
)

func TestBenchBinding(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Test Ridge"}`, 201)
	check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"72"}`, 201)
	check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"73"}`, 201)
	ctx := t.Context()
	var loco, car string
	if err := db.QueryRow(ctx, "SELECT id::text FROM equipment WHERE kind='Locomotive'").Scan(&loco); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(ctx, "SELECT id::text FROM equipment WHERE kind='Hopper'").Scan(&car); err != nil {
		t.Fatal(err)
	}
	status := bench.Status{Device: "demo"}
	bind := func(device, id string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		saveBinding(roster.Store{DB: db}, w, httptest.NewRequest("PUT", "/api/bench", nil), bench.Status{Device: device, Online: status.Online}, []string{"demo", "second"}, &id)
		if w.Code != want {
			t.Fatalf("got %d expected %d: %s", w.Code, want, w.Body)
		}
	}
	count := func(want int) {
		t.Helper()
		var got int
		if err := db.QueryRow(ctx, "SELECT count(*) FROM bench_binding WHERE device='demo'").Scan(&got); err != nil || got != want {
			t.Fatalf("bindings %d want %d: %v", got, want, err)
		}
	}
	pair := func(device string, on bool, label string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		savePairing(roster.Store{DB: db}, w, httptest.NewRequest("PUT", "/api/devices", nil), bench.Status{Device: device, Online: status.Online}, on, label)
		if w.Code != want {
			t.Fatalf("pair %d want %d: %s", w.Code, want, w.Body)
		}
	}
	pair("demo", true, "Yard", 409)
	bind("demo", loco, 409)
	status.Online = true
	bind("demo", loco, 409)
	pair("demo", true, strings.Repeat("x", 49), 400)
	pair("demo", true, "Yard", 200)
	pair("demo", true, "Other", 409)
	pair("second", true, "", 200)
	bind("", loco, 409)
	bind("demo", car, 400)
	bind("demo", loco, 200)
	pair("demo", false, "", 409)
	count(1)
	bind("second", loco, 409)
	checkMethod(t, h, "PUT", "equipment/"+loco, `{"kind":"Hopper","roadNumber":"72"}`, 200)
	count(0)
	checkMethod(t, h, "PUT", "equipment/"+loco, `{"kind":"Locomotive","roadNumber":"72"}`, 200)
	count(0)
	bind("demo", loco, 200)
	status.Online = false
	bind("demo", "", 200)
	pair("demo", false, "", 200)
	status.Online = true
	bind("demo", loco, 409)
	bind("second", loco, 200)
	count(0)
}

func TestDeviceHistoryIsolation(t *testing.T) {
	db, _ := database(t)()
	defer db.Close()
	cfg := `[{"name":"Yard","port":8771,"key":"` + strings.Repeat("11", 32) + `"},{"name":"Main","port":8772,"key":"` + strings.Repeat("22", 32) + `"}]`
	fleet, err := bench.Configure(cfg, "", "")
	if err != nil {
		t.Fatal(err)
	}
	ids := fleet.IDs()
	_, err = db.Exec(t.Context(), `INSERT INTO bench_event(device,message) VALUES ($1,'Decoder trip'),($2,'Bench started')`, ids[0], ids[1])
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	savePairing(roster.Store{DB: db}, w, httptest.NewRequest("PUT", "/api/devices", nil), bench.Status{Device: ids[0], Online: true}, true, "Mill yard")
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	app := Server{Devices: fleet}
	views, err := app.devices(roster.Store{DB: db}, httptest.NewRequest("GET", "/api/devices", nil))
	if err != nil || len(views) != 2 {
		t.Fatal("devices", err)
	}
	if views[0].Name != "Mill yard" || views[0].ConfiguredName != "Yard" || views[0].PairedAt == nil || views[1].PairedAt != nil || views[1].Name != "Main" {
		t.Fatal("pairing did not survive offline refresh", views)
	}
	if len(views[0].Events) != 2 || views[0].Events[0].Message != "Simulator paired" {
		t.Fatal(views[0].Events)
	}
	views[0].Events = views[0].Events[1:]
	for i, want := range []string{"Decoder trip", "Bench started"} {
		v := views[i]
		if v.Device != ids[i] || v.Online || v.Reading != nil || len(v.Events) != 1 || v.Events[0].Message != want {
			t.Fatalf("device %d: %+v", i, v)
		}
	}
}
