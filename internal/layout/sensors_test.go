// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"testing"
	"time"
)

func TestSensorTiming(t *testing.T) {
	d := Drawing{Segments: []Segment{{Block: "North", Section: "A"}, {Block: "South", Section: "A"}}}
	key := sectionKey{"North", "A"}
	var sim Detectors
	var snap Detection
	write := func(state string, config *SensorSimulation) {
		t.Helper()
		var err error
		snap, err = sim.evaluate(1, d, &DetectorInput{Revision: 1, Version: snap.Version, Block: "North", Section: "A", State: state, Simulation: config}, nil)
		if err != nil {
			t.Fatal(err)
		}
	}
	check := func(state, status string) {
		t.Helper()
		var err error
		snap, err = sim.evaluate(1, d, nil, nil)
		if err != nil || snap.Blocks[0].State != state || snap.Blocks[0].Sensors["A"].Status != status || len(snap.Blocks[1].Sensors) > 0 {
			t.Fatal(snap, err)
		}
	}
	write("", &SensorSimulation{Fault: "none", DelayMS: 2000, ExpireMS: 5000})
	write("clear", nil)
	check("unknown", "pending")
	s := sim.sensors[key]
	if sim.TickTrain(s.due.Add(-time.Nanosecond)) || !sim.TickTrain(s.due) {
		t.Fatal("wrong delivery time")
	}
	check("clear", "reported")
	if !sim.TickTrain(s.expires) {
		t.Fatal("missing expiry notification")
	}
	check("unknown", "stale")
	write("clear", nil)
	write("occupied", nil)
	sim.TickTrain(s.due)
	check("occupied", "reported")
	write("clear", nil)
	check("unknown", "pending")
	write("unknown", nil)
	if sim.TickTrain(time.Now().Add(time.Hour)) {
		t.Fatal("cancelled clear delivered")
	}
	check("unknown", "waiting")
	write("", &SensorSimulation{Fault: "none", DelayMS: 5000, ExpireMS: 2000})
	write("clear", nil)
	sim.TickTrain(time.Now().Add(time.Hour))
	check("unknown", "stale")
	write("occupied", nil)
	next, err := sim.evaluate(2, d, nil, nil)
	if err != nil || sim.TickTrain(time.Now().Add(time.Hour)) || len(next.Blocks[0].Sensors) > 0 || next.Blocks[0].State != "unknown" {
		t.Fatal(next, err)
	}
}

func TestSensorFaultsAndInterlocking(t *testing.T) {
	joint := Point{10, 0}
	d := Drawing{Segments: []Segment{
		{A: Point{}, B: joint, Block: "Line", Section: "A"},
		{A: joint, B: Point{20, 0}, Block: "Line", Section: "B"},
		{A: joint, B: Point{12, 5}}},
		Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2}, ReleaseMode: "sequence"}}}
	for _, scenario := range []string{"expiry", "missed", "stuck", "delayed exit", "remove"} {
		t.Run(scenario, func(t *testing.T) {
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
					t.Fatalf("%+v %v", result, err)
				}
				if err == nil {
					snap = result
				}
			}
			configure := func(section string, cfg SensorSimulation) {
				act(&DetectorInput{Section: section, Simulation: &cfg}, nil, false)
			}
			switch scenario {
			case "expiry":
				configure("A", SensorSimulation{Fault: "none", ExpireMS: 5000})
			case "missed":
				configure("A", SensorSimulation{Fault: "intermittent"})
			case "delayed exit":
				configure("B", SensorSimulation{Fault: "none", DelayMS: 500})
			case "remove":
				configure("A", SensorSimulation{Fault: "none", DelayMS: 500})
			}
			for _, area := range []string{"A", "B"} {
				act(&DetectorInput{Section: area, State: "clear"}, nil, false)
			}
			sim.TickTrain(time.Now().Add(time.Second))
			act(nil, nil, false)
			act(nil, &TurnoutInput{Name: "Main", Route: true}, false)
			train := &TurnoutInput{Train: &TrainInput{Route: "Main", Action: "start", Speed: 10, Length: 2}}
			if scenario == "expiry" {
				sim.sensors[sectionKey{"Line", "A"}].expires = time.Now().Add(-time.Second)
				act(nil, train, true)
				act(nil, nil, false)
				act(nil, train, true)
			} else {
				act(nil, train, false)
				start := sim.trains["Main"].last
				act(&DetectorInput{Section: "A", State: "clear"}, nil, true)
				switch scenario {
				case "remove":
					act(nil, &TurnoutInput{Train: &TrainInput{Route: "Main", Action: "remove"}}, false)
				case "stuck":
					configure("A", SensorSimulation{Fault: "stuck"})
				case "delayed exit":
					for _, ms := range []int{1000, 1200, 1500, 2200} {
						sim.TickTrain(start.Add(time.Duration(ms) * time.Millisecond))
					}
					if !sim.locked["Main"] || sim.trains["Main"] != nil {
						t.Fatal("expected pending clear after exit")
					}
					sim.TickTrain(start.Add(2700 * time.Millisecond))
					if sim.locked["Main"] || !sim.progress["Main"].Released {
						t.Fatal(sim.progress)
					}
					return
				}
				sim.TickTrain(start.Add(4 * time.Second))
				act(nil, nil, false)
			}
			status := snap.Interlocking["Main"]
			if !status.Locked || status.Progress.Fault == "" || status.Progress.Released {
				t.Fatal(snap)
			}
			if scenario == "stuck" {
				if snap.Blocks[0].State != "occupied" {
					t.Fatal(snap)
				}
				configure("A", SensorSimulation{Fault: "none"})
				if snap.Blocks[0].State != "unknown" {
					t.Fatal(snap)
				}
			}
		})
	}
}
