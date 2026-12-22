package layout

import (
	"math"
	"testing"
	"time"
)

func TestTrainGeometry(t *testing.T) {
	for _, x := range []struct {
		s    Segment
		want float64
	}{
		{Segment{Kind: "straight", B: Point{3, 4}}, 5},
		{Segment{Kind: "arc", B: Point{20, 0}, Control: &Point{10, 10}}, 10 * math.Pi},
		{Segment{Kind: "arc", B: Point{10, 10}, Control: &Point{20, 0}}, 15 * math.Pi},
		{Segment{Kind: "flex", B: Point{20, 0}, Control: &Point{10, 10}}, 22.955},
	} {
		if got := trackLength(x.s); math.Abs(got-x.want) > .002 {
			t.Fatal(got, x.want)
		}
	}
}
func TestTestTrain(t *testing.T) {
	joint := Point{10, 0}
	d := Drawing{Segments: []Segment{
		{A: Point{}, B: joint, Block: "Main", Section: "West"},
		{A: joint, B: Point{20, 0}, Block: "Main", Section: "East"},
		{A: joint, B: Point{12, 5}}},
		Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2}, ReleaseMode: "overlap"}}}
	for _, mode := range []string{"run", "remove", "fast", "manual"} {
		t.Run(mode, func(t *testing.T) {
			plan := d
			if mode == "manual" {
				plan.Routes = []Route{{Name: "Main", Entries: []int{3, 1}}}
			}
			var sim Detectors
			var snap Detection
			apply := func(in *DetectorInput, m *TurnoutInput) {
				t.Helper()
				var err error
				snap, err = sim.evaluate(1, plan, in, m)
				if err != nil {
					t.Fatal(err)
				}
			}
			cmd := func(action string) *TurnoutInput {
				return &TurnoutInput{Revision: 1, Version: snap.Version, Train: &TrainInput{Route: "Main", Action: action, Speed: 10, Length: 4}}
			}
			if _, err := sim.evaluate(1, plan, nil, cmd("start")); err == nil {
				t.Fatal("unlocked")
			}
			for _, section := range []string{"West", "East"} {
				apply(&DetectorInput{1, snap.Version, "Main", section, "clear"}, nil)
			}
			apply(nil, &TurnoutInput{Route: true, Name: "Main", Revision: 1, Version: snap.Version})
			apply(nil, cmd("start"))
			start := sim.train.last
			if snap.Train.Total != 20 || snap.Blocks[0].State != "occupied" {
				t.Fatal(snap)
			}
			if _, err := sim.evaluate(1, plan, &DetectorInput{1, snap.Version, "Main", "West", "clear"}, nil); err == nil {
				t.Fatal("manual override")
			}
			if _, err := sim.evaluate(1, plan, nil, cmd("start")); err == nil {
				t.Fatal("double start")
			}
			if mode == "manual" && snap.Blocks[0].Sections["East"] != "occupied" {
				t.Fatal("wrong direction")
			}
			if mode != "fast" {
				sim.TickTrain(start.Add(time.Second))
				apply(nil, nil)
				if snap.Blocks[0].Sections["West"] != "occupied" || snap.Blocks[0].Sections["East"] != "occupied" {
					t.Fatal(snap)
				}
				apply(nil, cmd("pause"))
				if sim.TickTrain(start.Add(time.Hour)) {
					t.Fatal("advanced while paused")
				}
				if mode == "remove" {
					apply(nil, cmd("remove"))
					if snap.Train != nil || snap.Blocks[0].State != "unknown" || !snap.Interlocking["Main"].Locked || snap.Interlocking["Main"].Progress.Fault == "" {
						t.Fatal(snap)
					}
					return
				}
				apply(nil, cmd("resume"))
				start = sim.train.last.Add(-time.Second)
				sim.TickTrain(start.Add(2100 * time.Millisecond))
				apply(nil, nil)
				if snap.Train == nil || snap.Blocks[0].State != "occupied" || !snap.Interlocking["Main"].Locked {
					t.Fatal("rear cleared early")
				}
			}
			sim.TickTrain(start.Add(3 * time.Second))
			apply(nil, nil)
			if snap.Train != nil || snap.Blocks[0].State != "clear" || snap.Interlocking["Main"].Locked != (mode == "manual") {
				t.Fatal(snap)
			}
		})
	}
}
