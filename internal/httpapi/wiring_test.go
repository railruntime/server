// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"testing"

	"github.com/railruntime/server/internal/layout"
)

func TestLayoutWiringPersistence(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	read := func() layout.Plan { return parse[layout.Plan](t, check(t, h, "layout/plan", "", 200)) }
	detect := func() layout.Detection { return parse[layout.Detection](t, check(t, h, "layout/detection", "", 200)) }
	put := func(path string, x any, status int) []byte {
		t.Helper()
		raw, err := json.Marshal(x)
		if err != nil {
			t.Fatal(err)
		}
		return checkMethod(t, h, "PUT", "layout/"+path, string(raw), status)
	}
	p := read()
	joint := layout.Point{X: 10}
	p.Drawing.Segments = []layout.Segment{
		{Kind: "straight", B: joint, Block: "Main", Section: "West"},
		{Kind: "straight", A: joint, B: layout.Point{X: 20}},
		{Kind: "straight", A: joint, B: layout.Point{X: 15, Y: 5}},
	}
	p.Drawing.Turnouts = []layout.Turnout{{Name: "Switch", Common: 1, Through: 2, Branch: 4, Position: "normal"}}
	p = parse[layout.Plan](t, put("plan?includeDrawing=true", p, 200))
	swID := p.Drawing.Turnouts[0].ID
	sectionID := p.Drawing.Segments[0].SectionID
	if swID == "" || sectionID == "" || read().Drawing.Turnouts[0].ID != swID {
		t.Fatal(p)
	}
	var id string
	cmd := func(action string, n int, target layout.HubTarget) layout.HubView {
		t.Helper()
		snap := detect()
		result := parse[layout.Detection](t, put("hub", layout.HubCommand{Revision: snap.Revision, Version: snap.Version, Action: action, Name: "Tower", ID: id, Channel: n, Target: target}, 200))
		if len(result.Hubs) > 0 {
			return result.Hubs[0]
		}
		return layout.HubView{}
	}
	empty := layout.HubTarget{}
	id = cmd("create", 0, empty).ID
	cmd("bind", 1, layout.HubTarget{Turnout: "Switch"})
	cmd("bind", 2, layout.HubTarget{Block: "Main", Section: "West"})
	put("detection", layout.DetectorInput{Revision: p.Revision, Version: detect().Version, Block: "Main", Section: "West", State: "clear"}, 200)
	db2, restarted := open()
	defer db2.Close()
	h = restarted
	snap := detect()
	if len(snap.Hubs) != 1 || snap.Hubs[0].ID != id || snap.Hubs[0].Status != "restored" || snap.Positions["Switch"] != "unknown" || snap.Blocks[0].State != "unknown" {
		t.Fatal(snap)
	}
	hub := cmd("connect", 0, empty)
	if len(hub.Channels) != 2 || hub.Channels[0].TargetID != swID || hub.Channels[1].TargetID != sectionID || hub.Channels[1].Sequence != 0 || hub.Channels[1].Saved != "" {
		t.Fatal(hub)
	}
	p.Drawing.Turnouts[0].Name = "East"
	p.Drawing.Segments[0].Section = "Approach"
	p.Drawing.Segments[0].A.X = 2
	put("plan", p, 200)
	p = read()
	hub = cmd("connect", 0, empty)
	if hub.Channels[0].Target.Turnout != "East" || hub.Channels[1].Target.Section != "Approach" || hub.Channels[0].Review != "" || hub.Channels[1].Review != "" {
		t.Fatal(hub)
	}
	// Swapping legs and extending the detector require review.
	p.Drawing.Turnouts[0].Through, p.Drawing.Turnouts[0].Branch = 4, 2
	p.Drawing.Segments[1].Block = "Main"
	p.Drawing.Segments[1].Section = "Approach"
	put("plan", p, 200)
	p = read()
	hub = cmd("connect", 0, empty)
	if hub.Channels[0].Review != "changed" || hub.Channels[1].Review != "changed" || detect().Positions["East"] != "unknown" {
		t.Fatal(hub)
	}
	put("detection", layout.DetectorInput{Revision: p.Revision, Version: detect().Version, Block: "Main", Section: "Approach", State: "clear"}, 409)
	// Same label, different equipment. Unassigning the orphan cannot
	// disturb the replacement, even when it is already on a new channel.
	p.Drawing.Turnouts[0].ID = ""
	put("plan", p, 200)
	p = read()
	if p.Drawing.Turnouts[0].ID == swID {
		t.Fatal("identity reused")
	}
	hub = cmd("connect", 0, empty)
	if hub.Channels[0].Review != "removed" {
		t.Fatal(hub)
	}
	cmd("bind", 3, layout.HubTarget{Turnout: "East"})
	cmd("unbind", 1, empty)
	cmd("unbind", 2, empty)
	db3, again := open()
	defer db3.Close()
	h = again
	hub = detect().Hubs[0]
	if len(hub.Channels) != 1 || hub.Channels[0].Number != 3 || hub.Channels[0].TargetID != p.Drawing.Turnouts[0].ID {
		t.Fatal(hub)
	}
	cmd("unbind", 3, empty)
	cmd("remove", 0, empty)
	db4, last := open()
	defer db4.Close()
	h = last
	if len(detect().Hubs) != 0 {
		t.Fatal("hub deletion did not persist")
	}
}
