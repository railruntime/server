// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
)

func TestCustomerContract(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(t.Context(), string(demo)+`
 UPDATE inventory SET unit_price=4 WHERE direction='produces';
 UPDATE car_capacity SET load_minutes=0,unload_minutes=0;`); err != nil {
		t.Fatal(err)
	}
	enc := func(v any) string {
		b, e := json.Marshal(v)
		if e != nil {
			t.Fatal(e)
		}
		return string(b)
	}
	state := func() economy.State { return parse[economy.State](t, check(t, h, "economy", "", 200)) }
	customer := func() economy.Stock {
		for _, s := range state().Stocks {
			if s.Direction == "consumes" {
				return s
			}
		}
		t.Fatal("missing consumer")
		return economy.Stock{}
	}
	board := func() economy.Board { return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
	dispatch := func(action string, id int64) {
		t.Helper()
		check(t, h, "freight", enc(economy.Dispatch{ID: id, Action: action}), 200)
	}
	advance := func(minutes int) {
		t.Helper()
		check(t, h, "economy/clock", enc(economy.Change{Action: "advance", Minutes: minutes, Revision: state().Clock.Revision}), 200)
	}
	c := customer()
	terms := &economy.ContractTerms{Quantity: 100, Minutes: 30, LatePercent: 25}
	setting := economy.Setting{IndustryID: c.IndustryID, CommodityID: c.CommodityID, Direction: c.Direction, Enabled: true, Capacity: 300, Contract: terms}
	save := func(code int) {
		t.Helper()
		setting.Revision = state().Clock.Revision
		checkMethod(t, h, "PUT", "economy/inventory", enc(setting), code)
	}
	terms.LatePercent = 101
	save(400)
	terms.LatePercent = 25
	save(200)
	if s := customer(); s.Contract == nil || s.Contract.DueIn != 30 || s.Needed != 100 {
		t.Fatal(s)
	}
	advance(1)
	save(200)
	if customer().Contract.DueIn != 29 {
		t.Fatal("ordinary edit reset deadline")
	}
	dispatch("generate", 0)
	save(400)
	orders := board().Orders
	if len(orders) != 2 || orders[0].DueIn == nil || *orders[0].DueIn != 29 || orders[0].LatePercent != 25 || customer().Needed != 0 {
		t.Fatal(orders)
	}
	dispatch("cancel", orders[1].ID)
	if customer().Needed != 30 {
		t.Fatal("cancelled load still booked")
	}
	dispatch("generate", 0)
	orders = board().Orders
	deliver := func(job economy.Order) {
		t.Helper()
		move := func(to string) {
			t.Helper()
			for _, pos := range parse[layout.Map](t, check(t, h, "layout", "", 200)).Positions {
				if pos.EquipmentID == job.CarID && pos.LocationID != to {
					check(t, h, "movements", enc(layout.Move{EquipmentID: job.CarID, Destination: &to, Revision: &pos.Revision}), 201)
				}
			}
		}
		move(job.Pickup)
		dispatch("load", job.ID)
		dispatch("depart", job.ID)
		move(job.Dropoff)
		dispatch("unload", job.ID)
		dispatch("deliver", job.ID)
	}
	advance(29)
	deliver(orders[0])
	if s := customer(); s.Contract.Delivered != 70 || s.Needed != 0 || s.Contract.DueIn != 0 {
		t.Fatal(s)
	}
	db.Close()
	db, h = open()
	defer db.Close()
	advance(5)
	if *board().Orders[0].DueIn != -5 {
		t.Fatal("deadline not retained")
	}
	deliver(orders[1])
	receipts := board().Receipts
	if len(receipts) != 2 || *receipts[0].LateMinutes != 5 || receipts[0].Discount != "30.00" || *receipts[1].LateMinutes != 0 || receipts[1].Discount != "0.00" {
		t.Fatal(receipts)
	}
	accounts := state().Statements
	if len(accounts) != 2 {
		t.Fatal(accounts)
	}
	for _, r := range accounts {
		if r.Industry == "River Power" && (r.Received != 2 || r.ContractLoads != 2 || r.LateLoads != 1 || r.WorstDelay != 5) ||
			r.Industry == "Summit Mine" && (r.Sent != 2 || r.ContractLoads != 0 || r.Received != 0) {
			t.Fatal(r)
		}
		if r.Industry == "Summit Mine" && r.Sales != "370.00" || r.Industry == "River Power" && r.Purchases != "370.00" {
			t.Fatal(r)
		}
	}
	if s := customer(); s.Contract.Delivered != 0 || s.Contract.DueIn != 30 || s.Needed != 100 {
		t.Fatal(s)
	}
	// Complete the next cycle early. No additional work until the next boundary.
	terms.Quantity = 50
	save(200)
	dispatch("generate", 0)
	jobs := board().Orders
	if len(jobs) != 1 {
		t.Fatal(jobs)
	}
	deliver(jobs[0])
	dispatch("enable", 0)
	advance(29)
	if len(board().Orders) != 0 || customer().Needed != 0 {
		t.Fatal("released early")
	}
	advance(1)
	if jobs = board().Orders; len(jobs) != 1 || *jobs[0].DueIn != 30 {
		t.Fatal(jobs)
	}
	dispatch("cancel", jobs[0].ID)
	setting.Contract = &economy.ContractTerms{}
	save(200)
	if s := customer(); s.Contract != nil || s.Demand != 0 {
		t.Fatal(s)
	}
}

// One available hopper forces the planner to choose between an urgent small
// contract, a later contract and a larger threshold order.
func TestContractPriority(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(t.Context(), string(demo)+`
 UPDATE equipment SET out_of_service=true WHERE road_number IN ('302','303');
 INSERT INTO industry(location_id,name) SELECT id,n FROM location CROSS JOIN (VALUES('Foundry'),('Kiln')) d(n) WHERE name='West Yard';
 INSERT INTO industry_flow SELECT i.id,c.id,'consumes' FROM industry i CROSS JOIN commodity c WHERE i.name IN ('Foundry','Kiln');
 INSERT INTO inventory(industry_id,commodity_id,direction,enabled,capacity,quantity60,rate,threshold,target,contract_amount,contract_minutes,contract_due)
 SELECT i.id,c.id,'consumes',true,100,0,0,0,0,qty,minutes,minutes
 FROM industry i JOIN (VALUES('Foundry',10,15),('Kiln',50,90)) d(n,qty,minutes) ON i.name=n CROSS JOIN commodity c;`); err != nil {
		t.Fatal(err)
	}
	check(t, h, "freight", `{"action":"enable"}`, 200)
	state := parse[economy.State](t, check(t, h, "economy", "", 200))
	body, err := json.Marshal(economy.Change{Action: "advance", Minutes: 525600, Revision: state.Clock.Revision})
	if err != nil {
		t.Fatal(err)
	}
	check(t, h, "economy/clock", string(body), 200)
	jobs := parse[economy.Board](t, check(t, h, "freight", "", 200)).Orders
	if len(jobs) != 1 || jobs[0].Customer != "Foundry" || jobs[0].Cargo != "10 tons Coal" || jobs[0].DueIn == nil || *jobs[0].DueIn != 15-525600 {
		t.Fatal(jobs)
	}
}
