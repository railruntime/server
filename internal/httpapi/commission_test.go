// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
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
	expect("untested")
	slot := 0
	pass, fail := true, false
	r := commissionReport{Format: "railruntime.simulated-commissioning.v1", Timestamp: time.Now().UTC(), Slot: &slot, Simulated: true}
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
	r.Checks = []benchCheck{{"Pairing", &pass, "Claim"}}
	check(t, h, path, body(), 400)
	r.Checks[0].Passed = &fail
	check(t, h, path, body(), 201)
	check(t, h, path, body(), 409)
	if f := expect("failed").Failed; len(f) != 1 || f[0] != "Pairing" {
		t.Fatal(f)
	}
	r.Checks[0].Passed = &pass
	for stage, n := range map[string]int{"Functions": 8, "Direction": 1, "Speed calibration": 10, "Safety": 4} {
		for i := 0; i < n; i++ {
			r.Checks = append(r.Checks, benchCheck{stage, &pass, "Checked"})
		}
	}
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
}
