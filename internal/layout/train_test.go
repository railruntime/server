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
				apply(&DetectorInput{Revision: 1, Version: snap.Version, Block: "Main", Section: section, State: "clear"}, nil)
			}
			apply(nil, &TurnoutInput{Route: true, Name: "Main", Revision: 1, Version: snap.Version})
			apply(nil, cmd("start"))
			start := sim.trains["Main"].last
			if snap.Trains[0].Total != 20 || snap.Blocks[0].State != "occupied" {
				t.Fatal(snap)
			}
			if _, err := sim.evaluate(1, plan, &DetectorInput{Revision: 1, Version: snap.Version, Block: "Main", Section: "West", State: "clear"}, nil); err == nil {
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
					if len(snap.Trains) != 0 || snap.Blocks[0].State != "unknown" || !snap.Interlocking["Main"].Locked || snap.Interlocking["Main"].Progress.Fault == "" {
						t.Fatal(snap)
					}
					return
				}
				apply(nil, cmd("resume"))
				start = sim.trains["Main"].last.Add(-time.Second)
				sim.TickTrain(start.Add(2100 * time.Millisecond))
				apply(nil, nil)
				if len(snap.Trains) == 0 || snap.Blocks[0].State != "occupied" || !snap.Interlocking["Main"].Locked {
					t.Fatal("rear cleared early")
				}
			}
			sim.TickTrain(start.Add(3 * time.Second))
			apply(nil, nil)
			if len(snap.Trains) != 0 || snap.Blocks[0].State != "clear" || snap.Interlocking["Main"].Locked != (mode == "manual") {
				t.Fatal(snap)
			}
		})
	}
}

func TestCabBacksThroughDetectors(t *testing.T) {
	joint := Point{10, 0}
	d := Drawing{Segments: []Segment{
		{A: Point{}, B: joint, Block: "Main", Section: "West"},
		{A: joint, B: Point{20, 0}, Block: "Main", Section: "East"},
		{A: joint, B: Point{12, 5}}},
		Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2}, ReleaseMode: "overlap"}}}
	var sim Detectors
	for i, k := range []string{"West", "East"} {
		if _, err := sim.evaluate(1, d, &DetectorInput{Revision: 1, Version: int64(i), Block: "Main", Section: k, State: "clear"}, nil); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := sim.evaluate(1, d, nil, &TurnoutInput{Revision: 1, Version: 2, Route: true, Name: "Main"}); err != nil {
		t.Fatal(err)
	}
	speed, end := 0, 0
	cab := &CabBinding{ID: "77", Ready: func() bool { return true }, Speed: func(limit int) int {
		if limit != 0 {
			end = limit
			speed = 0
		}
		return speed
	}}
	train := &TrainInput{Route: "Main", Action: "start", Cab: cab, Length: 4, Speed: 20}
	snap, err := sim.evaluate(1, d, nil, &TurnoutInput{Revision: 1, Version: 3, Train: train})
	if err != nil || snap.Trains[0].Cab != "77" || !snap.Trains[0].Paused {
		t.Fatal(snap, err)
	}
	now := sim.trains["Main"].last
	tick := func(percent int, dt time.Duration) Detection {
		speed = percent
		now = now.Add(dt)
		sim.TickTrain(now)
		v, err := sim.evaluate(1, d, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	if v := tick(80, time.Second); v.Trains[0].Distance != 16 || v.Blocks[0].Sections["West"] != "clear" {
		t.Fatal(v)
	}
	if v := tick(0, time.Minute); v.Trains[0].Distance != 16 || !v.Trains[0].Paused {
		t.Fatal(v)
	}
	if v := tick(-50, time.Second); v.Trains[0].Distance != 6 || v.Blocks[0].Sections["East"] != "clear" || v.Blocks[0].Sections["West"] != "occupied" || v.Interlocking["Main"].Progress.Fault == "" {
		t.Fatal(v)
	}
	if v := tick(-100, time.Second); end != -1 || v.Trains[0].Distance != 0 || !v.Trains[0].Paused {
		t.Fatal(v)
	}
	if v := tick(100, 2*time.Second); end != 1 || len(v.Trains) != 0 || !v.Interlocking["Main"].Locked || v.Blocks[0].State != "clear" {
		t.Fatal(v)
	}
}
