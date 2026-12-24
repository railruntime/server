// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"testing"
	"time"
)

func TestHubReceiver(t *testing.T) {
	now := time.Now()
	h := &virtualHub{HubView: HubView{Status: "online", Session: 2}}
	c := &hubChannel{hub: h}
	if !c.accept(hubFrame{2, 3, now, "occupied"}, now) {
		t.Fatal("fresh report rejected")
	}
	for _, f := range []hubFrame{
		{2, 3, now, "clear"}, {2, 1, now, "clear"}, {1, 9, now, "clear"},
		{2, 4, now.Add(-heartbeatTimeout), "clear"}, {2, 5, now.Add(time.Second), "clear"},
	} {
		if c.accept(f, now) || c.Sequence != 3 {
			t.Fatal("accepted old or invalid frame", f)
		}
	}
	if c.Rejected != 5 || !c.accept(hubFrame{2, 4, now, "clear"}, now) {
		t.Fatal(c)
	}
}

func TestHubRecovery(t *testing.T) {
	joint := Point{10, 0}
	d := Drawing{Segments: []Segment{
		{B: joint, Block: "Line", Section: "A"},
		{A: joint, B: Point{20, 0}, Block: "Line", Section: "B"},
		{A: joint, B: Point{12, 5}}},
		Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "reverse"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2}}}}
	var sim Detectors
	var snap Detection
	act := func(in *DetectorInput, m *TurnoutInput, reject bool) {
		t.Helper()
		if in != nil {
			in.Revision = 1
			in.Version = snap.Version
			in.Block = "Line"
		}
		if m != nil {
			m.Revision = 1
			m.Version = snap.Version
		}
		result, err := sim.evaluate(1, d, in, m)
		if (err != nil) != reject {
			t.Fatalf("%v %+v", err, result)
		}
		if err == nil {
			snap = result
		}
	}
	cmd := func(id, action string, n int, target HubTarget, reject bool) {
		t.Helper()
		act(nil, &TurnoutInput{Hub: &HubCommand{ID: id, Name: id, Action: action, Channel: n, Target: target}}, reject)
	}
	empty := HubTarget{}
	sw := HubTarget{Turnout: "SW"}
	a := HubTarget{Block: "Line", Section: "A"}
	b := HubTarget{Block: "Line", Section: "B"}
	cmd("East", "create", 0, empty, false)
	east := snap.Hubs[0].ID
	cmd("east", "create", 0, empty, true)
	cmd("West", "create", 0, empty, false)
	west := snap.Hubs[1].ID
	cmd(east, "bind", 1, sw, false)
	cmd(east, "bind", 2, a, false)
	cmd(west, "bind", 1, b, false)
	cmd(west, "bind", 2, a, true)
	cmd(west, "bind", 1, sw, true)
	cmd(west, "bind", 33, empty, true)
	cmd(west, "remove", 0, empty, true)
	for _, area := range []string{"A", "B"} {
		act(&DetectorInput{Section: area, State: "clear"}, nil, false)
	}
	act(nil, &TurnoutInput{Name: "SW", Simulation: &TurnoutSimulation{DelayMS: 2000, Fault: "none"}}, false)
	lock := &TurnoutInput{Name: "Main", Route: true}
	act(nil, lock, false)
	cmd(east, "unbind", 1, empty, true)
	cmd(east, "restart", 0, empty, false)
	if snap.Positions["SW"] != "unknown" || snap.Blocks[0].Sections["A"] != "unknown" || snap.Blocks[0].Sections["B"] != "clear" || len(sim.pendingThrows) > 0 {
		t.Fatal(snap)
	}
	act(&DetectorInput{Section: "A", State: "clear"}, nil, true)
	act(nil, &TurnoutInput{Name: "SW", Simulation: &TurnoutSimulation{Fault: "none"}}, true)
	cmd(east, "connect", 0, empty, false)
	cmd(east, "replay", 2, empty, false)
	if snap.Hubs[0].Channels[1].Reason != "Previous session" || snap.Positions["SW"] != "reverse" || snap.Blocks[0].State != "unknown" {
		t.Fatal(snap)
	}
	act(&DetectorInput{Section: "A", State: "clear"}, nil, false)
	act(nil, &TurnoutInput{Name: "Main", Route: true, Release: true}, false)
	act(nil, &TurnoutInput{Name: "SW", Simulation: &TurnoutSimulation{Fault: "none"}}, false)
	act(nil, lock, false)
	cmd(east, "disconnect", 0, empty, false)
	cmd(east, "connect", 0, empty, false)
	act(&DetectorInput{Section: "A", State: "clear"}, nil, false)
	status := snap.Interlocking["Main"]
	if !status.Locked || status.Reason == "" || !status.CanRelease {
		t.Fatal(status)
	}
	act(nil, &TurnoutInput{Train: &TrainInput{Route: "Main", Action: "start", Speed: 10, Length: 2}}, true)
	act(nil, &TurnoutInput{Name: "Main", Route: true, Release: true}, false)
	cmd(east, "unbind", 2, empty, false)
	cmd(east, "unbind", 1, empty, false)
	cmd(east, "remove", 0, empty, false)
	if len(snap.Hubs) != 1 || len(sim.bindings) != 1 {
		t.Fatal(snap)
	}
	act(&DetectorInput{Section: "B", Simulation: &SensorSimulation{DelayMS: 10000, Fault: "none"}}, nil, false)
	act(&DetectorInput{Section: "B", State: "clear"}, nil, false)
	cmd(west, "silence", 0, empty, false)
	deadline := sim.hubs[west].lastBeat.Add(heartbeatTimeout)
	if sim.TickTrain(deadline.Add(-time.Nanosecond)) || !sim.TickTrain(deadline) || sim.TickTrain(deadline.Add(time.Minute)) {
		t.Fatal("timeout or cancellation failed")
	}
	act(nil, nil, false)
	if snap.Hubs[0].Status != "timeout" || snap.Blocks[0].Sections["B"] != "unknown" {
		t.Fatal(snap)
	}
	reset, err := sim.evaluate(2, d, nil, nil)
	if err != nil || len(reset.Hubs) != 0 || len(sim.bindings) != 0 {
		t.Fatal(reset, err)
	}
}
