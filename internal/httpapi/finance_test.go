// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/operations"
)

func TestRailroadFinances(t *testing.T) {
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
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	state := func() economy.State { return parse[economy.State](t, check(t, h, "economy", "", 200)) }
	report := func() operations.Report {
		return parse[operations.Report](t, check(t, h, "operating-sessions/1", "", 200))
	}
	session := func(c operations.Command, code int) { t.Helper(); check(t, h, "operating-sessions", enc(c), code) }
	rates := func(r economy.Rates, code int) {
		t.Helper()
		checkMethod(t, h, "PUT", "economy/railroad", enc(r), code)
	}
	if state().Railroad.Totals.Enabled {
		t.Fatal("enabled by default")
	}
	r := economy.Rates{Revision: state().Clock.Revision, Enabled: true, Fee: "10.001", Cost: "3.50"}
	rates(r, 400)
	r.Fee = "10.25"
	rates(r, 200)
	rates(r, 409)
	session(operations.Command{Action: "start", Name: "Morning freight"}, 200)
	rev := int64(0)
	charge := operations.Command{ID: 1, Action: "expense", ExpenseRevision: &rev, EconomyID: "main", Amount: "0", Name: "Fuel"}
	session(charge, 400)
	charge.Amount = "13.05"
	session(charge, 200)
	session(charge, 409)
	if p := report(); len(p.Expenses) != 1 || p.Railroad[0].Profit != "-13.05" {
		t.Fatal(p)
	}
	rev = 1
	charge.Name = "Duplicate fuel"
	session(charge, 200)
	rev = 2
	void := operations.Command{ID: 1, Action: "voidExpense", ExpenseRevision: &rev, ExpenseID: report().Expenses[0].ID}
	session(void, 200)
	rev = 3
	session(void, 409)
	dispatch := func(a string, id int64) {
		t.Helper()
		check(t, h, "freight", enc(economy.Dispatch{Action: a, ID: id}), 200)
	}
	dispatch("generate", 0)
	orders := parse[economy.Board](t, check(t, h, "freight", "", 200)).Orders
	if len(orders) != 2 {
		t.Fatal(orders)
	}
	for i, o := range orders {
		if i == 1 {
			r.Revision = state().Clock.Revision
			r.Fee = "21.75"
			r.Cost = "4.45"
			rates(r, 200)
		}
		dispatch("load", o.ID)
		dispatch("depart", o.ID)
		for _, p := range parse[layout.Map](t, check(t, h, "layout", "", 200)).Positions {
			if p.EquipmentID == o.CarID {
				check(t, h, "movements", enc(layout.Move{EquipmentID: o.CarID, Destination: &o.Dropoff, Revision: &p.Revision}), 201)
			}
		}
		dispatch("unload", o.ID)
		dispatch("deliver", o.ID)
		check(t, h, "freight", enc(economy.Dispatch{Action: "deliver", ID: o.ID}), 400)
	}
	receipts := parse[economy.Board](t, check(t, h, "freight", "", 200)).Receipts
	if len(receipts) != 2 || receipts[0].RailFee == nil || *receipts[0].RailFee != "21.75" || receipts[1].RailCost == nil || *receipts[1].RailCost != "3.50" {
		t.Fatal(receipts)
	}
	totals := state().Railroad.Totals
	if totals.Revenue != "32.00" || totals.Deliveries != 2 || totals.DeliveryCost != "7.95" || totals.Expenses != "13.05" || totals.Profit != "11.00" {
		t.Fatal(totals)
	}
	if state().Statements[0].Purchases != "560.00" {
		t.Fatal(state().Statements)
	}
	session(operations.Command{ID: 1, Action: "end"}, 200)
	session(charge, 409)
	r.Enabled = false
	r.Revision = state().Clock.Revision
	rates(r, 200)
	db.Close()
	db, h = open()
	defer db.Close()
	p := report()
	if p.ExpenseRevision != 3 || len(p.Expenses) != 2 || p.Expenses[0].VoidedBy == "" || p.Railroad[0].Enabled || p.Railroad[0].Profit != "11.00" {
		t.Fatal(p)
	}
	if s := state().Railroad.Totals; s.Enabled || s.Profit != "11.00" {
		t.Fatal(s)
	}
	session(operations.Command{Action: "start", Name: "Afternoon"}, 200)
	rev = 0
	charge.ID = 2
	session(charge, 400)
}

func TestSeparateRailroadAccounts(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	other := parse[economy.Definition](t, check(t, h, "economies", `{"name":"Branch"}`, 201))
	query := "?economyId=" + other.ID
	state := func(s string) economy.State { return parse[economy.State](t, check(t, h, "economy"+s, "", 200)) }
	body, err := json.Marshal(economy.Rates{Revision: state(query).Clock.Revision, Enabled: true, Fee: "5.00", Cost: "1.00"})
	if err != nil {
		t.Fatal(err)
	}
	checkMethod(t, h, "PUT", "economy/railroad"+query, string(body), 200)
	check(t, h, "operating-sessions", `{"action":"start","name":"Two economies"}`, 200)
	rev := int64(0)
	expense, err := json.Marshal(operations.Command{ID: 1, Action: "expense", ExpenseRevision: &rev, EconomyID: other.ID, Amount: "1.10", Name: "Fuel"})
	if err != nil {
		t.Fatal(err)
	}
	check(t, h, "operating-sessions", string(expense), 200)
	if state("").Railroad.Totals.Profit != "0.00" || state(query).Railroad.Totals.Profit != "-1.10" {
		t.Fatal("expense leaked across economies")
	}
	rows := parse[operations.Report](t, check(t, h, "operating-sessions/1", "", 200)).Railroad
	if len(rows) != 1 || rows[0].EconomyID != other.ID || rows[0].Expenses != "1.10" {
		t.Fatal(rows)
	}
}
