// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
	"os"
	"testing"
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
