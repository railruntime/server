// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http/httptest"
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
		saveBinding(roster.Store{DB: db}, w, httptest.NewRequest("PUT", "/api/bench", nil), status, device, &id)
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
	bind("changed", loco, 409)
	bind("demo", car, 400)
	bind("demo", loco, 200)
	count(1)
	checkMethod(t, h, "PUT", "equipment/"+loco, `{"kind":"Hopper","roadNumber":"72"}`, 200)
	count(0)
	checkMethod(t, h, "PUT", "equipment/"+loco, `{"kind":"Locomotive","roadNumber":"72"}`, 200)
	count(0)
	bind("demo", loco, 200)
	status.Online = false
	bind("demo", "", 200)
	count(0)
}
