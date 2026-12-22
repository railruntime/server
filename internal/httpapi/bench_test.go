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
	bind("demo", loco, 409)
	status.Online = true
	bind("", loco, 409)
	bind("demo", car, 400)
	bind("demo", loco, 200)
	count(1)
	bind("second", loco, 409)
	checkMethod(t, h, "PUT", "equipment/"+loco, `{"kind":"Hopper","roadNumber":"72"}`, 200)
	count(0)
	checkMethod(t, h, "PUT", "equipment/"+loco, `{"kind":"Locomotive","roadNumber":"72"}`, 200)
	count(0)
	bind("demo", loco, 200)
	status.Online = false
	bind("demo", "", 200)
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
	app := Server{Devices: fleet}
	views, err := app.devices(roster.Store{DB: db}, httptest.NewRequest("GET", "/api/devices", nil))
	if err != nil || len(views) != 2 {
		t.Fatal("devices", err)
	}
	for i, want := range []string{"Decoder trip", "Bench started"} {
		v := views[i]
		if v.Device != ids[i] || v.Online || v.Reading != nil || len(v.Events) != 1 || v.Events[0].Message != want {
			t.Fatalf("device %d: %+v", i, v)
		}
	}
}
