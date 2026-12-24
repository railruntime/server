// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
)

func TestLocalFreight(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(t.Context(), string(demo)); err != nil {
		t.Fatal(err)
	}
	check(t, h, "freight", `{"action":"generate"}`, 200)
	board := func() economy.Board { return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
	train := func() layout.Consist { return parse[layout.Map](t, check(t, h, "layout", "", 200)).Consists[0] }
	encode := func(v any) string { data, _ := json.Marshal(v); return string(data) }
	post := func(c economy.LocalCommand, code int) { t.Helper(); check(t, h, "freight/local", encode(c), code) }
	current := func(action string) economy.LocalCommand {
		tr := train()
		c := economy.LocalCommand{Action: action, ConsistID: tr.ID, ConsistRevision: tr.Revision}
		if plans := board().Locals; len(plans) > 0 {
			c.Revision = plans[0].Revision
		}
		return c
	}
	move := func(to string, rev int64, code int) {
		t.Helper()
		tr := train()
		check(t, h, "consists/"+tr.ID+"/movements", encode(layout.TrainMove{Destination: &to, Revision: tr.Revision, LocalRevision: &rev, EconomyID: "main"}), code)
	}
	order := board().Orders[0]
	var yard, empty string
	if err = db.QueryRow(t.Context(), "SELECT id FROM location WHERE name='West Yard'").Scan(&yard); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(t.Context(), "SELECT id FROM equipment WHERE road_number='303'").Scan(&empty); err != nil {
		t.Fatal(err)
	}
	add := current("empty")
	add.Destination = yard
	add.CarID = order.CarID
	post(add, 400)
	add.CarID = empty
	post(add, 200)
	post(add, 409)
	job := current("order")
	job.OrderID = order.ID
	post(job, 200)
	if len(board().Locals[0].Tasks) != 5 || len(train().Members) != 2 {
		t.Fatal("planning changed the train")
	}
	bad := current("earlier")
	bad.Index = 1
	post(bad, 400)
	for _, i := range []int{2, 1, 3, 2, 4, 3} {
		up := current("earlier")
		up.Index = i
		post(up, 200)
	}
	db.Close()
	db, h = open()
	defer db.Close()
	if board().Locals[0].Tasks[0].CarID != order.CarID {
		t.Fatal("lost stop order")
	}
	stale := current("complete")
	post(stale, 409)
	move(order.Pickup, stale.Revision-1, 409)
	move(yard, stale.Revision, 409)
	move(order.Pickup, stale.Revision, 201)
	post(stale, 409)
	post(current("complete"), 200)
	if len(train().Members) != 3 {
		t.Fatal("pickup missing")
	}
	post(current("complete"), 400)
	dispatch := func(action string) {
		t.Helper()
		check(t, h, "freight", encode(economy.Dispatch{Action: action, ID: order.ID}), 200)
	}
	advance := func(minutes int) {
		state := parse[economy.State](t, check(t, h, "economy", "", 200))
		check(t, h, "economy/clock", encode(economy.Change{Revision: state.Clock.Revision, Action: "advance", Minutes: minutes}), 200)
	}
	dispatch("load")
	advance(15)
	dispatch("depart")
	post(current("complete"), 200)
	move(order.Dropoff, current("complete").Revision, 201)
	post(current("complete"), 400)
	dispatch("unload")
	advance(10)
	dispatch("deliver")
	post(current("complete"), 200)
	// Another operator moves the planned empty while this crew has the list open.
	relocate := func(to string) {
		t.Helper()
		for _, p := range parse[layout.Map](t, check(t, h, "layout", "", 200)).Positions {
			if p.EquipmentID == empty {
				check(t, h, "movements", encode(layout.Move{EquipmentID: empty, Destination: &to, Revision: &p.Revision}), 201)
				return
			}
		}
		t.Fatal("missing empty car")
	}
	pickup := current("complete")
	relocate(yard)
	post(pickup, 409)
	if current("complete") != pickup || len(train().Members) != 3 {
		t.Fatal("failed pickup changed the plan or consist")
	}
	relocate(order.Dropoff)
	post(current("complete"), 200)
	if len(train().Members) != 4 {
		t.Fatal("empty pickup missing")
	}
	move(yard, current("complete").Revision, 201)
	post(current("complete"), 200)
	if len(train().Members) != 3 || len(board().Locals[0].Tasks) != 0 || len(board().Receipts) != 1 {
		t.Fatal("setout changed ledger or failed")
	}
	if err = db.QueryRow(t.Context(), "SELECT location_id FROM equipment WHERE id=$1", empty).Scan(&empty); err != nil || empty != yard {
		t.Fatal("empty car not at yard", err)
	}
	visit := current("visit")
	visit.Destination = yard
	post(visit, 200)
	post(current("remove"), 200)
	post(visit, 409)
}
