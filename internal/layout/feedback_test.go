package layout

import (
	"testing"
	"time"
)

func TestTurnoutFeedback(t *testing.T) {
	joint := Point{10, 0}
	d := Drawing{
		Segments: []Segment{
			{A: Point{}, B: joint, Block: "Line", Section: "A"},
			{A: joint, B: Point{20, 0}, Block: "Line", Section: "B"},
			{A: joint, B: Point{18, 4}, Block: "Line", Section: "C"},
		},
		Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2}}, {Name: "Spur", Entries: []int{0, 4}, ReleaseMode: "sequence"}},
	}
	for _, scenario := range []string{"delay", "stuck", "offline", "early occupancy", "redraw", "invalid"} {
		t.Run(scenario, func(t *testing.T) {
			var sim Detectors
			var snap Detection
			act := func(input *DetectorInput, move *TurnoutInput, reject bool) {
				t.Helper()
				if move != nil {
					move.Revision = 1
					move.Version = snap.Version
				}
				result, err := sim.evaluate(1, d, input, move)
				if (err != nil) != reject {
					t.Fatalf("unexpected result for %+v: %v %+v", move, err, result)
				}
				if err == nil {
					snap = result
				}
			}
			set := func(section, state string) {
				act(&DetectorInput{Revision: 1, Version: snap.Version, Block: "Line", Section: section, State: state}, nil, false)
			}
			config := func(delay int, fault string, reject bool) {
				act(nil, &TurnoutInput{Name: "SW", Simulation: &TurnoutSimulation{delay, fault}}, reject)
			}
			lock := func(name string, release, reject bool) {
				act(nil, &TurnoutInput{Route: true, Name: name, Release: release}, reject)
			}
			start := func(reject bool) {
				act(nil, &TurnoutInput{Train: &TrainInput{Route: "Spur", Action: "start", Length: 2, Speed: 5}}, reject)
			}
			for _, s := range []string{"A", "B", "C"} {
				set(s, "clear")
			}
			switch scenario {
			case "invalid":
				config(-1, "none", true)
				config(30001, "none", true)
				config(0, "bad", true)
				act(nil, &TurnoutInput{Name: "SW", Position: "normal", Simulation: &TurnoutSimulation{Fault: "none"}}, true)
				return
			case "offline":
				config(0, "offline", false)
				lock("Spur", false, true)
				config(0, "none", false)
				lock("Spur", false, false)
				config(0, "offline", false)
				start(true)
				lock("Spur", true, true)
				config(0, "none", false)
				start(true) // interrupted automatic release cycle
				lock("Spur", true, false)
				return
			case "stuck":
				config(0, "stuck", false)
				lock("Spur", false, false)
				if snap.Positions["SW"] != "normal" || !snap.Interlocking["Spur"].CanRelease {
					t.Fatal(snap)
				}
				start(true)
				lock("Main", false, true)
				config(0, "none", false)
				start(true) // restoring feedback does not reissue a throw
				lock("Spur", true, false)
				lock("Spur", false, false)
				start(false)
				config(0, "offline", true)
				return
			}
			config(1000, "none", false)
			lock("Spur", false, false)
			f := snap.Feedback["SW"]
			due := sim.pendingThrows["SW"]
			if !f.Moving || f.Requested != "reverse" || snap.Positions["SW"] != "unknown" || snap.Interlocking["Spur"].CanRelease {
				t.Fatal(snap)
			}
			if scenario == "redraw" {
				next, err := sim.evaluate(2, d, nil, nil)
				if err != nil || sim.TickTrain(due) || next.Positions["SW"] != "normal" || next.Feedback["SW"].Moving {
					t.Fatal(next, err)
				}
				return
			}
			lock("Main", false, true)
			lock("Spur", true, true)
			config(0, "none", true)
			start(true)
			if scenario == "early occupancy" {
				for _, s := range []string{"A", "C"} {
					set(s, "occupied")
					set(s, "clear")
				}
				status := snap.Interlocking["Spur"]
				if !status.Locked || status.Progress.Fault == "" {
					t.Fatal(status)
				}
			}
			version := snap.Version
			if sim.TickTrain(due.Add(-time.Nanosecond)) || !sim.TickTrain(due) || sim.TickTrain(due.Add(time.Second)) {
				t.Fatal("unexpected timer notification")
			}
			act(nil, nil, false)
			if snap.Version != version+1 || snap.Positions["SW"] != "reverse" || snap.Feedback["SW"].Moving {
				t.Fatal(snap)
			}
			start(scenario == "early occupancy")
		})
	}
}
