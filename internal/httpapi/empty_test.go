// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
)

func TestEmptyRequests(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(t.Context(), string(demo)+`
 UPDATE equipment SET location_id=(SELECT id FROM location WHERE name='West Yard') WHERE road_number='301';
 UPDATE equipment SET location_id=NULL WHERE road_number='302';
 UPDATE location SET car_limit=2 WHERE name='Pine Ridge';
 UPDATE equipment SET out_of_service=true WHERE road_number='303';`); err != nil {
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
	train := func() layout.Consist { return parse[layout.Map](t, check(t, h, "layout", "", 200)).Consists[0] }
	check(t, h, "freight", `{"action":"enable"}`, 200)
	state := parse[economy.State](t, check(t, h, "economy", "", 200))
	check(t, h, "economy/clock", encode(economy.Change{Action: "advance", Minutes: 1, Revision: state.Clock.Revision}), 200)
	b := board()
	if len(b.Orders) != 2 || b.Orders[0].EmptyFrom == nil || *b.Orders[0].EmptyFrom == "" || b.Orders[1].EmptyFrom == nil || *b.Orders[1].EmptyFrom != "" {
		t.Fatal(b.Orders)
	}
	job := b.Orders[0]
	tr := train()
	post := func(cmd economy.LocalCommand, status int) {
		t.Helper()
		check(t, h, "freight/local", encode(cmd), status)
	}
	cmd := economy.LocalCommand{ConsistID: tr.ID, ConsistRevision: tr.Revision, Action: "supply", OrderID: b.Orders[1].ID}
	post(cmd, 400)
	cmd.OrderID = job.ID
	cmd.Origin = job.Pickup
	post(cmd, 409)
	cmd.Origin = *job.EmptyFrom
	post(cmd, 200)
	b = board()
	tasks := b.Locals[0].Tasks
	if len(tasks) != 2 || tasks[0].Kind != "pickup" || tasks[0].Location != cmd.Origin || tasks[1].Kind != "setout" || tasks[1].Location != job.Pickup || tasks[1].OrderID != job.ID || b.Sidings[0].Planned != 2 {
		t.Fatal(b)
	}
	cmd.Revision = b.Locals[0].Revision
	post(cmd, 400)
	cmd.Action = "complete"
	post(cmd, 200)
	db.Close()
	db, h = open()
	defer db.Close()
	cmd.Revision = board().Locals[0].Revision
	cmd.ConsistRevision = train().Revision
	check(t, h, "consists/"+tr.ID+"/movements", encode(layout.TrainMove{Destination: &job.Pickup, Revision: cmd.ConsistRevision, LocalRevision: &cmd.Revision, EconomyID: "main"}), 201)
	cmd.ConsistRevision = train().Revision
	check(t, h, "freight", encode(economy.Dispatch{Action: "load", ID: job.ID}), 400)
	post(cmd, 200)
	b = board()
	if len(b.Locals[0].Tasks) != 0 || len(train().Members) != len(tr.Members) || len(b.Receipts) != 0 || b.Orders[0].EmptyFrom != nil || b.Orders[0].Stage != "assigned" || b.Sidings[0].Planned != 2 || b.Sidings[0].Recorded != 1 {
		t.Fatal(b)
	}
	check(t, h, "freight", encode(economy.Dispatch{Action: "load", ID: job.ID}), 200)
}
