// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

func TestCommissionHistory(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	id := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"102"}`, 201)).ID
	path := "equipment/" + id + "/commissioning"
	check(t, h, "equipment", `{"kind":"Boxcar","roadNumber":"200"}`, 201)
	expect := func(status string) readinessRow {
		t.Helper()
		rows := parse[[]readinessRow](t, check(t, h, "commissioning", "", 200))
		if len(rows) != 1 || rows[0].ID != id || rows[0].Status != status {
			t.Fatal(rows)
		}
		return rows[0]
	}
	initial := expect("untested")
	if len(initial.ProfileID) != 64 || initial.NextInspection != "" {
		t.Fatal(initial)
	}
	if _, err := db.Exec(t.Context(), "UPDATE equipment SET next_inspection='2026-01-02' WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	if unit := expect("untested"); unit.NextInspection != "2026-01-02" || unit.ProfileID != initial.ProfileID {
		t.Fatal(unit)
	}
	slot := 0
	pass, fail := true, false
	r := commissionReport{Format: reportVersion, Suite: "host-2", SimulatorID: strings.Repeat("a", 64), WireVersion: 1, Timestamp: time.Now().UTC().Add(-3 * time.Hour), Slot: &slot, Simulated: true}
	r.Locomotive.ID = id
	r.Locomotive.Name = "102"
	r.Locomotive.Profile = throttle.DefaultProfile()
	r.Locomotive.Performance = throttle.DefaultPerformance()
	body := func() string {
		b, err := json.Marshal(r)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	r.ConfigurationID = r.configurationID()
	r.Checks = []benchCheck{{ID: "pairing.claim", Stage: "Pairing", Passed: &pass, Detail: "Claim"}}
	check(t, h, path, body(), 400)
	r.Checks[0].Passed = &fail
	check(t, h, path, body(), 201)
	check(t, h, path, body(), 409)
	if f := expect("failed").Failed; len(f) != 1 || f[0] != "Pairing" {
		t.Fatal(f)
	}
	r.Checks[0].Passed = &pass
	add := func(id, stage string) {
		r.Checks = append(r.Checks, benchCheck{ID: id, Stage: stage, Passed: &pass, Detail: "Checked " + id})
	}
	add("direction.sequence", "Direction")
	for _, id := range []string{"safety.cab_stop", "safety.local_stop", "safety.trip_clear", "safety.watchdog"} {
		add(id, "Safety")
	}
	for i := 0; i < 8; i++ {
		add("function.f"+strconv.Itoa(i), "Functions")
	}
	for _, v := range []int{10, -10, 250, -250, 500, -500, 750, -750, 1000, -1000} {
		add("speed."+strconv.Itoa(v), "Speed calibration")
		c := &r.Checks[len(r.Checks)-1]
		c.Expected = &v
		c.Actual = &v
	}
	for _, idx := range []int{2, 6, 14} {
		saved := r.Checks[idx]
		r.Checks[idx] = r.Checks[idx+1]
		check(t, h, path, body(), 400)
		r.Checks[idx] = saved
	}
	detail := r.Checks[2].Detail
	r.Checks[2].Detail = r.Checks[3].Detail
	check(t, h, path, body(), 400)
	r.Checks[2].Detail = detail
	wrong := 12
	speed := r.Checks[14]
	r.Checks[14].Actual = &wrong
	check(t, h, path, body(), 400)
	r.Checks[14].Expected = &wrong
	check(t, h, path, body(), 400)
	r.Checks[14] = speed
	r.Locomotive.Performance.Braking++
	check(t, h, path, body(), 400)
	r.Locomotive.Performance.Braking--
	r.Suite = "old"
	check(t, h, path, body(), 400)
	r.Suite = "host-2"
	r.Simulated = false
	check(t, h, path, body(), 400)
	r.Simulated = true
	check(t, h, "equipment/wrong/commissioning", body(), 400)
	check(t, h, path, body(), 201)
	expect("passed")
	type page struct {
		Records []commissionRecord
		More    bool
	}
	get := func(suffix string) page { return parse[page](t, check(t, h, path+suffix, "", 200)) }
	records := get("").Records
	if len(records) != 2 || len(records[0].Changed) != 0 || len(records[0].Report.Checks) != 24 || *records[1].Report.Checks[0].Passed {
		t.Fatal(records)
	}
	if _, err := db.Exec(t.Context(), `UPDATE equipment SET throttle_performance='{"maximum":40,"braking":20,"acceleration":5,"momentum":true}',out_of_service=true WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if changes := get("").Records[0].Changed; len(changes) != 1 || changes[0] != "performance" {
		t.Fatal(changes)
	}
	if row := expect("changed"); !row.Out || len(row.Changed) != 1 {
		t.Fatal(row)
	}
	for i := 0; i < 9; i++ {
		r.Timestamp = r.Timestamp.Add(time.Second)
		check(t, h, path, body(), 201)
	}
	p := get("")
	if !p.More || len(p.Records) != 10 || len(get("?before="+p.Records[9].ID).Records) != 1 {
		t.Fatal("history pagination")
	}

	for i := range r.Checks {
		if r.Checks[i].Stage == "Functions" {
			r.Checks[i].Passed = &fail
			break
		}
	}
	r.Timestamp = r.Timestamp.Add(-time.Hour)
	check(t, h, path, body(), 201)
	expect("changed")
	r.Timestamp = r.Timestamp.Add(2 * time.Hour)
	check(t, h, path, body(), 201)
	if row := expect("failed"); len(row.Changed) != 1 || row.Failed[0] != "Functions" {
		t.Fatal(row)
	}

	r.Timestamp = time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC)
	check(t, h, path, body(), 400)
	// Recreate a previously stored pass from a misconfigured bench clock.
	if _, err := db.Exec(t.Context(), `INSERT INTO simulated_commissioning(equipment_id,report,fingerprint,imported_by)
 SELECT equipment_id, jsonb_set(report,'{timestamp}','"2099-01-01T00:00:00Z"'), 'old','test' FROM simulated_commissioning ORDER BY id LIMIT 1 OFFSET 1`); err != nil {
		t.Fatal(err)
	}
	if !expect("failed").ClockError || !get("").Records[0].ClockError {
		t.Fatal("clock warning missing")
	}
	if _, err := db.Exec(t.Context(), `UPDATE simulated_commissioning SET imported_at='2000-01-01'`); err != nil {
		t.Fatal(err)
	}
	if expect("review").Tested != nil {
		t.Fatal("future run selected")
	}
	if _, err := db.Exec(t.Context(), `UPDATE simulated_commissioning SET imported_at=now(),report=jsonb_set(report,'{format}','"railruntime.simulated-commissioning.v1"') WHERE id=$1`, records[0].ID); err != nil {
		t.Fatal(err)
	}
	if expect("review").Tested == nil {
		t.Fatal("legacy run missing")
	}
}
