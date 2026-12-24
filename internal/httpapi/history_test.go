// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/railruntime/server/internal/roster"
)

func TestHistoryKeepsOriginalAssignment(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"History"}`, 201)
	check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"1"}`, 201)
	check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"2"}`, 201)
	var a, b string
	if err := db.QueryRow(t.Context(), `SELECT min(id::text),max(id::text) FROM equipment`).Scan(&a, &b); err != nil {
		t.Fatal(err)
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(t.Context(), sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO bench_pairing(device) VALUES ('test')")
	exec("INSERT INTO bench_binding(device,equipment_id) VALUES ('test',$1)", a)
	exec("INSERT INTO bench_event(device,message) VALUES ('test','Decoder trip')")
	exec("UPDATE bench_binding SET equipment_id=$1 WHERE device='test'", b)
	exec("INSERT INTO bench_event(device,message,observed) VALUES ('test','late',now()-interval '1 day'),('test','Recovered',clock_timestamp())")
	exec("INSERT INTO movement(equipment_id,label,origin,destination,note) VALUES ($1,'Unit','North','South','')", a)
	read := func(id string) string {
		w := httptest.NewRecorder()
		listHistory(roster.Store{DB: db}, w, httptest.NewRequest("GET", "/api/locomotives/history?id="+id, nil))
		if w.Code != 200 {
			t.Fatal(w.Body)
		}
		return w.Body.String()
	}
	app := New(roster.Store{DB: db}, http.NotFoundHandler(), "railruntime-test-only")
	stop := app.StartHistory(db)
	app.enqueueHistory([]string{a, b}, "Layout", "alex", "Consist · Control taken")
	stop()
	first, second := read(a), read(b)
	if !strings.Contains(first, "Control taken") || !strings.Contains(second, "Control taken") {
		t.Fatal(first, second)
	}
	if !strings.Contains(first, "Decoder trip") || !strings.Contains(first, "North → South") || strings.Contains(first, "Recovered") || !strings.Contains(second, "Recovered") || strings.Contains(second, "Decoder trip") || strings.Contains(second, "late") {
		t.Fatal(first, second)
	}
	exec("INSERT INTO locomotive_event(equipment_id,source,message) SELECT $1,'Layout',i::text FROM generate_series(1,510) i", b)
	var count int
	if err := db.QueryRow(t.Context(), "SELECT count(*) FROM locomotive_event WHERE equipment_id=$1", b).Scan(&count); err != nil || count != 500 {
		t.Fatal(count, err)
	}
	if strings.Count(read(b), `"source"`) != 100 {
		t.Fatal("response limit")
	}
}
