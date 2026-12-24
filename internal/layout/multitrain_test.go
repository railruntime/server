package layout

import (
	"testing"
	"time"
)

func parallelPlan() Drawing {
	var d Drawing
	for i, name := range []string{"North", "South"} {
		y := float64(10 * i)
		j := Point{10, y}
		d.Segments = append(d.Segments,
			Segment{A: Point{0, y}, B: j, Block: name, Section: "West"},
			Segment{A: j, B: Point{20, y}, Block: name, Section: "East"},
			Segment{A: j, B: Point{18, y + 5}})
		p := 6 * i
		d.Turnouts = append(d.Turnouts, Turnout{Name: name, Common: p + 1, Through: p + 2, Branch: p + 4, Position: "normal"})
		d.Routes = append(d.Routes, Route{Name: name, Entries: []int{p, p + 2}, ReleaseMode: "overlap"})
	}
	return d
}

func TestParallelTrains(t *testing.T) {
	for _, mode := range []string{"finish", "remove", "cabs"} {
		t.Run(mode, func(t *testing.T) {
			d := parallelPlan()
			var sim Detectors
			var snap Detection
			apply := func(in *DetectorInput, move *TurnoutInput) {
				t.Helper()
				var err error
				snap, err = sim.evaluate(1, d, in, move)
				if err != nil {
					t.Fatal(err)
				}
			}
			for _, name := range []string{"North", "South"} {
				for _, area := range []string{"West", "East"} {
					apply(&DetectorInput{Revision: 1, Version: snap.Version, Block: name, Section: area, State: "clear"}, nil)
				}
				apply(nil, &TurnoutInput{Revision: 1, Version: snap.Version, Route: true, Name: name})
			}
			cmd := func(name, action string, cab *CabBinding) *TurnoutInput {
				return &TurnoutInput{Revision: 1, Version: snap.Version, Train: &TrainInput{Route: name, Action: action, Speed: 10, Length: 4, Cab: cab}}
			}
			var a, b *CabBinding
			north, south := 0, 0
			if mode == "cabs" {
				a = &CabBinding{ID: "77", Units: []string{"77"}, Ready: func() bool { return true }, Speed: func(int) int { return north }}
				b = &CabBinding{ID: "consist:2", Units: []string{"88", "99"}, Ready: func() bool { return true }, Speed: func(int) int { return south }}
			}
			apply(nil, cmd("North", "start", a))
			if a != nil {
				if !sim.UsesCab(a.ID, nil) || !sim.UsesCab(b.ID, a.Units) || sim.UsesCab(b.ID, b.Units) {
					t.Fatal("cross-layout cab ownership")
				}
				overlap := *b
				overlap.Units = []string{"77", "99"}
				for _, dup := range []*CabBinding{a, &overlap} {
					if _, err := sim.evaluate(1, d, nil, cmd("South", "start", dup)); err == nil {
						t.Fatal("duplicated placed equipment")
					}
				}
			}
			apply(nil, cmd("South", "start", b))
			if len(snap.Trains) != 2 || snap.Trains[0].Route != "North" || snap.Trains[1].Route != "South" {
				t.Fatal(snap)
			}
			for _, name := range []string{"North", "South"} {
				if _, err := sim.evaluate(1, d, &DetectorInput{Revision: 1, Version: snap.Version, Block: name, Section: "West", State: "clear"}, nil); err == nil {
					t.Fatal("manual override")
				}
			}
			if a == nil {
				apply(nil, cmd("North", "pause", nil))
			}
			south = 100
			start := sim.trains["South"].last
			sim.TickTrain(start.Add(time.Second))
			apply(nil, nil)
			if snap.Trains[0].Distance != 0 || snap.Trains[1].Distance != 10 || snap.Interlocking["North"].Progress.Entered != 1 || snap.Interlocking["South"].Progress.Entered != 2 {
				t.Fatal(snap)
			}
			if mode == "remove" {
				apply(nil, cmd("North", "remove", nil))
			}
			sim.TickTrain(start.Add(3 * time.Second))
			apply(nil, nil)
			if !snap.Interlocking["North"].Locked || snap.Interlocking["South"].Locked || snap.Blocks[1].State != "clear" {
				t.Fatal(snap)
			}
			if mode == "remove" {
				if snap.Blocks[0].State != "unknown" || len(snap.Trains) != 0 {
					t.Fatal(snap)
				}
				return
			}
			if len(snap.Trains) != 1 || snap.Trains[0].Route != "North" || snap.Blocks[0].State != "occupied" {
				t.Fatal(snap)
			}
			if a == nil {
				apply(nil, cmd("North", "resume", nil))
			}
			north = 100
			sim.TickTrain(start.Add(6 * time.Second))
			apply(nil, nil)
			if len(snap.Trains) != 0 || snap.Interlocking["North"].Locked || snap.Blocks[0].State != "clear" {
				t.Fatal(snap)
			}
		})
	}
}
