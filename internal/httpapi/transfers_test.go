// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"fmt"
	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
	"os"
	"testing"
)

func TestTransload(t *testing.T) {
	for _, automatic := range []bool{true, false} {
		t.Run(fmt.Sprint(automatic), func(t *testing.T) {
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
			_, err = db.Exec(ctx, `INSERT INTO track_layout(id,site_id,name,economy_id) VALUES('inner','home','Inner','main');
 UPDATE location SET layout_id='inner',car_limit=3 WHERE name='River Bend';
 UPDATE inventory SET rate=0;
 UPDATE equipment SET location_id=(SELECT id FROM location WHERE name='Pine Ridge') WHERE road_number='302';
 UPDATE simulation SET simulated_at='1954-06-04 08:00'`)
			if err != nil {
				t.Fatal(err)
			}
			enc := func(v any) string {
				b, err := json.Marshal(v)
				if err != nil {
					t.Fatal(err)
				}
				return string(b)
			}
			board := func() economy.Board { t.Helper(); return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
			stock := func() economy.State { t.Helper(); return parse[economy.State](t, check(t, h, "economy", "", 200)) }
			advance := func(m int) {
				t.Helper()
				check(t, h, "economy/clock", enc(economy.Change{Action: "advance", Minutes: m, Revision: stock().Clock.Revision}), 200)
			}
			action := func(id int64, a string, status int) {
				t.Helper()
				check(t, h, "freight", enc(economy.Dispatch{Action: a, ID: id}), status)
			}
			locs := parse[layout.Map](t, check(t, h, "layout", "", 200)).Locations
			ids := map[string]string{}
			for _, l := range locs {
				ids[l.Name] = l.ID
			}
			link := economy.Link{Name: "River barge", Origin: ids["Pine Ridge"], Destination: ids["West Yard"], Cost: 7.25, Minutes: 60, Capacity: 1, Automatic: automatic}
			check(t, h, "freight/links", enc(link), 400)
			link.Destination = ids["River Bend"]
			other := parse[economy.Definition](t, check(t, h, "economies", `{"name":"Elsewhere"}`, 201))
			check(t, h, "freight/links?economyId="+other.ID, enc(link), 400)
			link = parse[economy.Link](t, check(t, h, "freight/links", enc(link), 201))
			resource := "freight/links/" + link.ID
			checkMethod(t, h, "PUT", "layouts/inner/economy", `{"economyId":"","revision":1}`, 400)
			for _, v := range stock().Stocks {
				if v.Direction == "produces" {
					price, cost := 2.25, 1.10
					setting := economy.Setting{Revision: stock().Clock.Revision, IndustryID: v.IndustryID, CommodityID: v.CommodityID, Direction: v.Direction, Enabled: true, Capacity: v.Capacity, UnitPrice: &price, UnitCost: &cost}
					price = 2.251
					checkMethod(t, h, "PUT", "economy/inventory", enc(setting), 400)
					price = 2.25
					checkMethod(t, h, "PUT", "economy/inventory", enc(setting), 200)
				}
			}
			action(0, "generate", 200)
			orders := board().Orders
			if len(orders) != 2 {
				t.Fatal(orders)
			}
			initial := stock()
			if len(initial.Shipments) != 2 || initial.Stocks[0].Needed != 0 || initial.Stocks[1].Available != 40 || initial.Stocks[0].Layout != "Inner" {
				t.Fatal(initial)
			}
			for _, o := range orders {
				action(o.ID, "load", 200)
			}
			advance(15)
			for _, o := range orders {
				action(o.ID, "depart", 200)
			}
			first := orders[0]
			dispatch := economy.Dispatch{ID: first.ID, CarID: first.CarID, Action: "send", LinkID: link.ID, LinkRevision: 2}
			check(t, h, "freight", enc(dispatch), 400)
			dispatch.LinkRevision = 1
			check(t, h, "operating-sessions", `{"action":"start","name":"Barge"}`, 200)
			check(t, h, "freight", enc(economy.Dispatch{ID: first.ID, Action: "claim", SessionID: 1}), 200)
			check(t, h, "freight", enc(dispatch), 409)
			dispatch.ClaimID = board().Orders[0].ClaimID
			check(t, h, "freight", enc(dispatch), 200)
			check(t, h, "freight", enc(economy.Dispatch{ID: orders[1].ID, Action: "send", CarID: orders[1].CarID, LinkID: link.ID, LinkRevision: 1}), 400)
			if b := board(); len(b.Orders) != 1 || len(b.Trips) != 1 || b.Trips[0].Remaining != 60 || b.TransferCost != 7.25 {
				t.Fatal(b)
			}
			action(0, "generate", 200)
			if len(board().Orders) != 1 {
				t.Fatal("lost demand reservation")
			}
			if sidings := board().Sidings; len(sidings) != 1 || sidings[0].Planned != 3 || sidings[0].Recorded != 1 {
				t.Fatal("cargo in transit lost customer space", sidings)
			}
			shipment := func() economy.Shipment {
				t.Helper()
				for _, m := range stock().Shipments {
					if m.OrderID == first.ID {
						return m
					}
				}
				t.Fatal("missing shipment")
				return economy.Shipment{}
			}
			if m := shipment(); m.Stage != "transit" || m.Remaining != 60 || m.Amount != 70 || m.Connection != link.Name || stock().Stocks[1].Available != 40 {
				t.Fatal(m)
			}
			if len(parse[economy.State](t, check(t, h, "economy?economyId="+other.ID, "", 200)).Shipments) != 0 {
				t.Fatal("cross-economy shipments")
			}
			action(first.ID, "arrive", 400)
			var receiving string
			if err := db.QueryRow(ctx, "SELECT id FROM equipment WHERE road_number='303'").Scan(&receiving); err != nil {
				t.Fatal(err)
			}
			take := economy.Dispatch{Action: "collect", ID: first.ID, CarID: receiving}
			check(t, h, "freight", enc(take), 400)
			checkMethod(t, h, "DELETE", resource, enc(link), 400)
			link.Minutes = 10
			link.Cost = 12
			link.Automatic = !automatic
			link = parse[economy.Link](t, checkMethod(t, h, "PUT", resource, enc(link), 200))
			db.Close()
			next, app := open()
			defer next.Close()
			h = app
			advance(90)
			trip := board().Trips[0]
			if trip.Remaining != 0 || trip.Cost != 7.25 || trip.Automatic != automatic {
				t.Fatal(trip)
			}
			if automatic {
				if trip.Arrived != "1954-06-04 09:15" {
					t.Fatal(trip)
				}
			} else {
				if shipment().Stage != "confirmation" {
					t.Fatal(shipment())
				}
				if trip.Arrived != "" {
					t.Fatal(trip)
				}
				check(t, h, "freight", enc(take), 400)
				action(first.ID, "arrive", 200)
			}
			action(first.ID, "arrive", 400)
			check(t, h, "freight?economyId="+other.ID, enc(take), 400)
			check(t, h, "freight", enc(economy.Dispatch{Action: "collect", ID: first.ID, CarID: first.CarID}), 400)
			if shipment().Stage != "pickup" {
				t.Fatal(shipment())
			}
			check(t, h, "freight", enc(take), 200)
			if shipment().Stage != "loaded" {
				t.Fatal(shipment())
			}
			check(t, h, "freight", enc(take), 400)
			checkMethod(t, h, "DELETE", resource, enc(link), 200)
			b := board()
			if b.Orders[0].CarID != receiving || b.Orders[0].Stage != "loaded" || b.Trips[0].Collected == "" || b.Trips[0].ReceivingCar == "" {
				t.Fatal(b)
			}
			action(first.ID, "unload", 200)
			advance(10)
			if len(stock().Statements) != 0 {
				t.Fatal("posted before delivery")
			}
			action(first.ID, "deliver", 200)
			if len(stock().Shipments) != 1 {
				t.Fatal("delivered freight still active")
			}
			statements := stock().Statements
			if len(statements) != 2 || statements[0].Margin != "-164.75" || statements[0].Transfers != "7.25" || statements[1].Margin != "80.50" || statements[1].Sales != "157.50" {
				t.Fatal(statements)
			}
			if len(parse[economy.State](t, check(t, h, "economy?economyId="+other.ID, "", 200)).Statements) != 0 {
				t.Fatal("cross-economy accounting")
			}
			if len(board().Receipts) != 1 || board().TransferCost != 7.25 {
				t.Fatal(board())
			}
			for _, v := range stock().Stocks {
				if v.Direction == "consumes" && v.Quantity != 90 || v.Direction == "produces" && v.Quantity != 40 {
					t.Fatal(v)
				}
			}
			var count int
			if err := next.QueryRow(ctx, `SELECT count(*) FROM equipment e JOIN location l ON e.location_id=l.id WHERE (e.id=$1 AND l.name='Pine Ridge') OR (e.id=$2 AND l.name='River Bend')`, first.CarID, receiving).Scan(&count); err != nil || count != 2 {
				t.Fatal("physical car moved", err)
			}
		})
	}
}
