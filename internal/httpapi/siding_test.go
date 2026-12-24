// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
)

func TestSidingSpots(t *testing.T) {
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
	encode := func(v any) string {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	board := func() economy.Board { return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
	check(t, h, "freight", `{"action":"generate"}`, 200)
	jobs := board().Orders
	mine := layout.Location{ID: jobs[0].Pickup, Name: "Pine Ridge", Kind: "Industry", CarLimit: -1}
	save := func(code int) { t.Helper(); checkMethod(t, h, "PUT", "locations/"+mine.ID, encode(mine), code) }
	save(400)
	mine.CarLimit = 1
	mine.LoadSpots = []string{"Tipple", "tipple"}
	save(400)
	mine.LoadSpots = []string{" Tipple "}
	mine.UnloadSpots = []string{"Pit", "Tipple"}
	save(200)
	act := func(i int, action, spot string, code int) {
		t.Helper()
		check(t, h, "freight", encode(economy.Dispatch{ID: jobs[i].ID, Action: action, Spot: spot}), code)
	}
	act(0, "load", "", 400)
	act(0, "load", "Pit", 400)
	act(0, "load", "Tipple", 200)
	db.Close()
	db, h = open()
	defer db.Close()
	if board().Orders[0].Spot != "Tipple" {
		t.Fatal("lost assigned spot")
	}
	act(1, "load", "Tipple", 400)
	mine.LoadSpots = nil
	save(409)
	act(0, "cancel", "", 200)
	act(1, "load", "Tipple", 200)
	state := parse[economy.State](t, check(t, h, "economy", "", 200))
	check(t, h, "economy/clock", encode(economy.Change{Revision: state.Clock.Revision, Action: "advance", Minutes: 15}), 200)
	act(1, "depart", "", 200)
	if board().Orders[0].Spot != "" {
		t.Fatal("spot not released")
	}
	save(200)
}

func TestCapacityAwareFreight(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup string
		want  int
	}{
		{"unlimited", "", 2},
		{"full customer", "UPDATE location SET car_limit=1 WHERE name='River Bend'", 0},
		{"one open space", "UPDATE location SET car_limit=2 WHERE name='River Bend'", 1},
		{"cars already at supplier", "UPDATE location SET car_limit=2 WHERE name='Pine Ridge'", 2},
		{"only one pickup fits", `UPDATE location SET car_limit=1 WHERE name='Pine Ridge';
 UPDATE equipment SET location_id=NULL WHERE kind='Hopper'`, 1},
		{"full supplier permits only spotted car", `UPDATE location SET car_limit=1 WHERE name='Pine Ridge';
 UPDATE equipment SET location_id=NULL WHERE road_number='302'`, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			open := database(t)
			db, h := open()
			defer db.Close()
			demo, err := os.ReadFile("../../demo/railroad.sql")
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(t.Context(), string(demo)+"\n"+tc.setup); err != nil {
				t.Fatal(err)
			}
			generate := func() { t.Helper(); check(t, h, "freight", `{"action":"generate"}`, 200) }
			board := func() economy.Board { return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
			generate()
			generate()
			b := board()
			if len(b.Orders) != tc.want {
				t.Fatalf("want %d orders, got %+v, sidings %+v", tc.want, b.Orders, b.Sidings)
			}
			for _, s := range b.Sidings {
				if s.Planned != s.Limit {
					t.Fatalf("expected full siding, got %+v", s)
				}
			}
			if tc.name == "only one pickup fits" {
				body, err := json.Marshal(economy.Dispatch{Action: "cancel", ID: b.Orders[0].ID})
				if err != nil {
					t.Fatal(err)
				}
				check(t, h, "freight", string(body), 200)
				if usage := board().Sidings; len(usage) != 1 || usage[0].Planned != 0 {
					t.Fatal("cancelled pickup still counted", usage)
				}
				generate()
				if jobs := board().Orders; len(jobs) != 1 || jobs[0].ID == b.Orders[0].ID {
					t.Fatal("pickup slot was not reused", jobs)
				}
			}
			if tc.name != "one open space" {
				return
			}
			if len(b.Sidings) != 1 || b.Sidings[0].Recorded != 1 || b.Sidings[0].Planned != 2 {
				t.Fatal(b.Sidings)
			}
			check(t, h, "freight", `{"action":"enable"}`, 200)
			advance := func() {
				state := parse[economy.State](t, check(t, h, "economy", "", 200))
				body, _ := json.Marshal(economy.Change{Revision: state.Clock.Revision, Action: "advance", Minutes: 1})
				check(t, h, "economy/clock", string(body), 200)
			}
			advance()
			if len(board().Orders) != 1 {
				t.Fatal("automatic planning exceeded limit")
			}
			// Free the parked hopper's space and retry on the next clock tick.
			if _, err = db.Exec(t.Context(), `UPDATE equipment SET location_id=(SELECT id FROM location WHERE name='West Yard') WHERE road_number='303'`); err != nil {
				t.Fatal(err)
			}
			advance()
			after := board()
			if len(after.Orders) != 2 || after.Sidings[0].Planned != 2 || after.Sidings[0].Recorded != 0 {
				t.Fatal(after)
			}
		})
	}
}
