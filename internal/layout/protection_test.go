// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"strings"
	"testing"
	"time"
)

func protectedRoute(t *testing.T) (*Detectors, TrainInput) {
	t.Helper()
	d := Drawing{
		Segments: []Segment{
			{B: Point{10, 0}, Block: "West", Section: "A"},
			{A: Point{10, 0}, B: Point{20, 0}, Block: "East", Section: "B", Checkpoints: map[string]float64{"gate": 0}},
			{A: Point{10, 0}, B: Point{12, 5}},
		},
		Turnouts: []Turnout{{Name: "Junction", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2}}},
		Signals:  []Signal{{Name: "Home", Block: "West", Next: "East"}, {Name: "Entry", Block: "East", Route: "Main"}},
	}
	sim := &Detectors{}
	for _, s := range d.Segments[:2] {
		if _, err := sim.evaluate(1, d, &DetectorInput{Revision: 1, Version: sim.version, Block: s.Block, Section: s.Section, State: "clear"}, nil); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := sim.evaluate(1, d, nil, &TurnoutInput{Revision: 1, Version: sim.version, Route: true, Name: "Main"}); err != nil {
		t.Fatal(err)
	}
	return sim, TrainInput{Action: "start", Route: "Main", Speed: 8, Length: 4, ApproachSpeed: 2}
}

func startProtected(t *testing.T, sim *Detectors, in TrainInput) *testTrain {
	t.Helper()
	if _, err := sim.evaluate(1, sim.trainPlan, nil, &TurnoutInput{Revision: 1, Version: sim.version, Train: &in}); err != nil {
		t.Fatal(err)
	}
	return sim.trains[in.Route]
}

func TestProtectedBoundaryAndRecovery(t *testing.T) {
	for _, state := range []string{"occupied", "unknown"} {
		t.Run(state, func(t *testing.T) {
			sim, in := protectedRoute(t)
			hits := 0
			in.Observe = func(string, time.Time, bool) { hits++ }
			train := startProtected(t, sim, in)
			start := train.last
			east := sectionKey{"East", "B"}
			west := sectionKey{"West", "A"}
			sim.setReading(sim.trainPlan, east, state)
			sim.TickTrain(start.Add(time.Second))
			if train.Speed != 2 || train.Distance != 2 || !strings.HasPrefix(train.Restriction, "Approach") {
				t.Fatal(train.TrainState)
			}
			sim.TickTrain(start.Add(time.Hour))
			if train.Distance != 9.75 || train.Speed != 0 || train.Paused || !strings.HasPrefix(train.Restriction, "Held") {
				t.Fatal(train.TrainState)
			}
			sim.TickTrain(start.Add(2 * time.Hour))
			if hits != 0 || train.Distance != 9.75 || sim.readings[east] != state || sim.readings[west] != "occupied" {
				t.Fatal("crossed blocked boundary")
			}
			sim.setReading(sim.trainPlan, east, "clear")
			sim.TickTrain(start.Add(2*time.Hour + time.Second))
			if train.Distance != 10 || train.Speed != 8 || sim.readings[east] != "occupied" || sim.readings[west] != "occupied" {
				t.Fatal(train.TrainState)
			}
			sim.TickTrain(start.Add(2*time.Hour + 3*time.Second))
			if hits != 1 || len(sim.trains) != 0 || sim.readings[west] != "clear" || sim.readings[east] != "clear" {
				t.Fatal("failed to clear own occupancy", hits, train.TrainState)
			}
		})
	}
}

func TestProtectedHoldsAndManualPause(t *testing.T) {
	sim, in := protectedRoute(t)
	train := startProtected(t, sim, in)
	now := train.last
	tick := func() { now = now.Add(time.Second); sim.TickTrain(now) }
	sim.positions["Junction"] = "unknown"
	tick()
	if train.Distance != 0 || train.Speed != 0 {
		t.Fatal("passed missing points")
	}
	act := func(action string) {
		t.Helper()
		if err := sim.commandTrain(sim.trainPlan, TrainInput{Route: in.Route, Action: action}, RouteStatus{}, now); err != nil {
			t.Fatal(err)
		}
	}
	act("pause")
	sim.positions["Junction"] = "normal"
	tick()
	if train.Distance != 0 || !train.Paused {
		t.Fatal("manual pause overridden")
	}
	act("resume")
	tick()
	if train.Distance != 8 {
		t.Fatal(train.TrainState)
	}
	sim.interrupted[in.Route] = "Lost hub"
	tick()
	if train.Speed != 0 || train.Distance != 8 {
		t.Fatal("restarted interrupted route")
	}
}

func TestProtectionSettings(t *testing.T) {
	sim, in := protectedRoute(t)
	for _, speed := range []float64{-1, 0.49, 9} {
		bad := in
		bad.ApproachSpeed = speed
		if _, err := newTrain(sim.trainPlan, sim.trainPlan.Routes[0], bad, time.Now()); err == nil {
			t.Fatal(speed)
		}
	}
	cab := in
	cab.Cab = &CabBinding{}
	if _, err := newTrain(sim.trainPlan, sim.trainPlan.Routes[0], cab, time.Now()); err == nil {
		t.Fatal("cab accepted automatic limits")
	}
	sim.trainPlan.Signals[0].Turnout = "Junction"
	sim.trainPlan.Signals[0].Position = "reverse"
	if _, err := sim.evaluate(1, sim.trainPlan, nil, &TurnoutInput{Revision: 1, Version: sim.version, Train: &in}); err == nil || len(sim.trains) != 0 {
		t.Fatal("passed entrance Stop")
	}
	in.ApproachSpeed = 0
	train := startProtected(t, sim, in)
	sim.TickTrain(train.last.Add(time.Second))
	if train.Distance != 8 {
		t.Fatal("advisory run changed")
	}
}

func TestProtectedExternalDetector(t *testing.T) {
	sim, in := protectedRoute(t)
	route := func(release bool) {
		t.Helper()
		_, err := sim.evaluate(1, sim.trainPlan, nil, &TurnoutInput{Revision: 1, Version: sim.version, Route: true, Name: in.Route, Release: release})
		if err != nil {
			t.Fatal(err)
		}
	}
	route(true)
	now := time.Now()
	apply := func(cmd HubCommand) {
		t.Helper()
		if err := sim.manageHub(cmd, now, nil); err != nil {
			t.Fatal(err)
		}
	}
	apply(HubCommand{Action: "create", Name: "Tower"})
	id := sim.hubViews(now)[0].ID
	apply(HubCommand{Action: "bind", ID: id, Channel: 1, Target: HubTarget{Block: "East", Section: "B"}})
	apply(HubCommand{Action: "disconnect", ID: id})
	pair := func() func(string) {
		t.Helper()
		apply(HubCommand{Action: "pair", ID: id})
		reply, _, err := sim.exchange(id, sim.hubs[id].peer.secret, PeerInput{}, now)
		if err != nil {
			t.Fatal(err)
		}
		secret := reply.Secret
		return func(state string) {
			t.Helper()
			reply, _, err = sim.exchange(id, secret, PeerInput{reply.Sequence, []PeerSample{{1, state, 0}}}, now)
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	report := pair()
	report("clear")
	route(false)
	train := startProtected(t, sim, in)
	now = train.last
	report("occupied")
	for i := 0; i < 5; i++ {
		now = now.Add(time.Second)
		report("occupied")
		sim.TickTrain(now)
	}
	if train.Distance != 9.75 || train.Speed != 0 {
		t.Fatal(train.TrainState)
	}
	report("clear")
	now = now.Add(time.Second)
	sim.TickTrain(now)
	if train.Distance != 10 || train.Speed != 8 {
		t.Fatal(train.TrainState)
	}
	// An external occupation is never discounted as the simulation's own train.
	report("occupied")
	now = now.Add(time.Second)
	sim.TickTrain(now)
	if train.Speed != 0 || train.Distance != 10 {
		t.Fatal("external occupancy ignored")
	}
	now = now.Add(heartbeatTimeout)
	sim.TickTrain(now)
	pair()("clear")
	sim.TickTrain(now.Add(time.Second))
	if train.Speed != 0 || train.Distance != 10 || sim.interrupted[in.Route] == "" {
		t.Fatal("re-pairing restarted interrupted train")
	}
}
