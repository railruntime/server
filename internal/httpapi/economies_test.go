// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
)

func TestIndependentEconomies(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	ctx := t.Context()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, string(demo)); err != nil {
		t.Fatal(err)
	}
	inner := parse[layout.Network](t, check(t, h, "layouts", `{"siteId":"home","name":"Inner"}`, 201))
	if inner.EconomyID != "" {
		t.Fatal("new layouts should start unassigned")
	}
	// Split the demo's two industries between layouts.
	if _, err = db.Exec(ctx, "UPDATE location SET layout_id=$1 WHERE name='River Bend'", inner.ID); err != nil {
		t.Fatal(err)
	}
	other := parse[economy.Definition](t, check(t, h, "economies", `{"name":"Valley"}`, 201))
	check(t, h, "economies", `{"name":"VALLEY"}`, 400)
	checkMethod(t, h, "PUT", "economies/"+other.ID, `{"name":"River","revision":1}`, 200)
	checkMethod(t, h, "PUT", "economies/"+other.ID, `{"name":"Stale","revision":1}`, 409)
	q := "?economyId=" + other.ID
	check(t, h, "economy?economyId=bad", "", 400)
	check(t, h, "freight?economyId=bad", "", 400)
	state := func(s string) economy.State {
		t.Helper()
		return parse[economy.State](t, check(t, h, "economy"+s, "", 200))
	}
	board := func(s string) economy.Board {
		t.Helper()
		return parse[economy.Board](t, check(t, h, "freight"+s, "", 200))
	}
	clock := func(s, action string, minutes int) {
		t.Helper()
		body, _ := json.Marshal(economy.Change{Action: action, Minutes: minutes, Revision: state(s).Clock.Revision})
		check(t, h, "economy/clock"+s, string(body), 200)
	}
	assign := func(layoutID, id string, rev, status int) {
		t.Helper()
		checkMethod(t, h, "PUT", "layouts/"+layoutID+"/economy", fmt.Sprintf(`{"economyId":%q,"revision":%d}`, id, rev), status)
	}
	if len(state("").Stocks) != 1 || len(state(q).Stocks) != 0 {
		t.Fatal("unassigned inventory visible")
	}
	before := state(q).Clock
	clock("", "advance", 60)
	if state(q).Clock != before || state("").Stocks[0].Quantity != 192 {
		t.Fatal("clock isolation")
	}
	assign(inner.ID, other.ID, 1, 200)
	assign(inner.ID, "main", 1, 409)
	stock := state(q).Stocks[0]
	if stock.Quantity != 20 {
		t.Fatal("unassigned inventory advanced", stock)
	}
	payload, _ := json.Marshal(economy.Setting{Remove: true, IndustryID: stock.IndustryID, CommodityID: stock.CommodityID, Direction: stock.Direction, Revision: state("").Clock.Revision})
	checkMethod(t, h, "PUT", "economy/inventory", string(payload), 400)
	check(t, h, "freight"+q, `{"action":"enable"}`, 200)
	clock(q, "advance", 60)
	check(t, h, "freight", `{"action":"generate"}`, 200)
	if state(q).Stocks[0].Quantity != 8 || state("").Stocks[0].Quantity != 192 || len(board("").Orders)+len(board(q).Orders) != 0 || board("").Auto {
		t.Fatal("cross-economy production or freight")
	}
	clock(q, "resume", 0)
	assign("main", other.ID, 1, 400)
	clock(q, "pause", 0)
	assign("main", other.ID, 1, 200)
	clock(q, "advance", 1)
	orders := board(q).Orders
	if len(orders) == 0 || len(board("").Orders) != 0 || len(state("").Stocks) != 0 {
		t.Fatal("shared planner", orders)
	}
	assign(inner.ID, "", 2, 400)
	var job economy.Order
	for _, o := range orders {
		var spotted bool
		if err := db.QueryRow(ctx, "SELECT location_id::text=$1 FROM equipment WHERE id=$2", o.Pickup, o.CarID).Scan(&spotted); err != nil {
			t.Fatal(err)
		}
		if spotted {
			job = o
			break
		}
	}
	if job.ID == 0 {
		t.Fatal("no spotted car")
	}
	act := func(s, action string, status int) {
		t.Helper()
		check(t, h, "freight"+s, fmt.Sprintf(`{"action":%q,"id":%d}`, action, job.ID), status)
	}
	act("", "cancel", 400)
	act(q, "load", 200)
	clock("", "advance", 300)
	act(q, "depart", 400)
	clock(q, "advance", 15)
	act(q, "depart", 200)
	if _, err := db.Exec(ctx, "UPDATE equipment SET location_id=$1 WHERE id=$2", job.Dropoff, job.CarID); err != nil {
		t.Fatal(err)
	}
	act(q, "unload", 200)
	clock(q, "advance", 10)
	act(q, "deliver", 200)
	if len(board(q).Receipts) != 1 || len(board("").Receipts) != 0 {
		t.Fatal("receipt isolation")
	}
	if _, err := db.Exec(ctx, "UPDATE inventory SET unit_price=99 WHERE direction='produces'"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	next, app := open()
	defer next.Close()
	h = app
	if rows := state(q).Statements; len(rows) != 2 || rows[0].Transfers != "0.00" || rows[1].Sales != "0.00" {
		t.Fatal("direct delivery changed after repricing or restart", rows)
	}
	if len(state(q).Stocks) != 2 || len(board(q).Receipts) != 1 {
		t.Fatal("membership lost on restart")
	}
}

func TestEconomyWorker(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	ctx := t.Context()
	check(t, h, "economies", `{"name":"Workshop"}`, 201)
	_, err := db.Exec(ctx, `UPDATE simulation SET running=true,offline=economy_id<>'main',last_tick=now()-interval '3 minutes'`)
	if err != nil {
		t.Fatal(err)
	}
	store := economy.Store{DB: db}
	if err = store.AdvanceDue(ctx, true, nil); err != nil {
		t.Fatal(err)
	}
	var ok bool
	if err = db.QueryRow(ctx, `SELECT bool_and(CASE WHEN economy_id='main' THEN NOT running AND elapsed_minutes=0 ELSE running AND elapsed_minutes=3 END) FROM simulation`).Scan(&ok); err != nil || !ok {
		t.Fatal("startup", err)
	}
	if _, err = db.Exec(ctx, `UPDATE simulation SET last_tick=now()-interval '2 minutes'`); err != nil {
		t.Fatal(err)
	}
	notified := false
	if err = store.AdvanceDue(ctx, false, func() { notified = true }); err != nil || !notified {
		t.Fatal("worker", err)
	}
	if err = db.QueryRow(ctx, "SELECT sum(elapsed_minutes)=5 FROM simulation").Scan(&ok); err != nil || !ok {
		t.Fatal("due clocks", err)
	}
}

func TestUpgradeEconomy(t *testing.T) {
	open := database(t)
	db, _ := open()
	defer db.Close()
	ctx := t.Context()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, string(demo)); err != nil {
		t.Fatal(err)
	}
	// Rebuild the old singleton and pre-membership tables in the private schema.
	_, err = db.Exec(ctx, `DROP TABLE industry_runtime,rail_expense,local_freight,transfer_trip,transfer_link; DROP VIEW industry_economy;
 ALTER TABLE track_layout DROP COLUMN economy_id;
 ALTER TABLE freight DROP COLUMN economy_id;
 ALTER TABLE freight_receipt DROP COLUMN economy_id;
 ALTER TABLE simulation DROP COLUMN economy_id, DROP COLUMN name, DROP COLUMN name_revision;
 ALTER TABLE simulation ADD COLUMN singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton);
 UPDATE simulation SET simulated_at='1954-06-04 08:00',elapsed_minutes=45,revision=8,auto_freight=true;
 INSERT INTO freight(car_id,commodity_id,supplier,customer,amount,stage,ready_at)
 SELECT car_id,commodity_id,a.id,b.id,10,'loading',60 FROM car_capacity,industry a,industry b
 WHERE a.name='Summit Mine' AND b.name='River Power' LIMIT 1;`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	next, h := open()
	defer next.Close()
	state := parse[economy.State](t, check(t, h, "economy", "", 200))
	board := parse[economy.Board](t, check(t, h, "freight", "", 200))
	if state.Clock.Date != "1954-06-04T08:00" || state.Clock.Revision != 8 || len(state.Stocks) != 2 || !board.Auto || len(board.Orders) != 1 || board.Orders[0].Remaining != 15 {
		t.Fatal(state, board)
	}
}
