package layout

import "testing"

func TestNamedRoutes(t *testing.T) {
	line := func(a, b Point) Segment { return Segment{Kind: "straight", A: a, B: b} }
	a, b, c, d, e, f := Point{1, 2}, Point{2, 2}, Point{3, 2}, Point{4, 2}, Point{2, 3}, Point{3, 3}
	plan := Drawing{Width: 10, Height: 10, Grid: 1, Scale: 100, Pins: map[string]Point{},
		Segments: []Segment{line(a, b), line(b, c), line(c, d), line(b, e), line(c, f), line(d, Point{5, 2}), line(d, Point{4, 3})},
		Turnouts: []Turnout{{Name: "West", Common: 1, Through: 6, Branch: 2, Position: "normal"}, {Name: "East", Common: 3, Through: 8, Branch: 4, Position: "normal"}, {Name: "Far", Common: 5, Through: 10, Branch: 12, Position: "reverse"}},
		Routes:   []Route{{Name: "Main", Entries: []int{0, 2, 4}, AllowUnassigned: true}, {Name: "Back", Entries: []int{5, 3, 1}, AllowUnassigned: true}}}
	if err := plan.validate(); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Main", "Back"} {
		var sim Detectors
		before, _ := sim.evaluate(2, plan, nil, nil)
		snap, err := sim.evaluate(2, plan, nil, &TurnoutInput{Revision: 2, Name: name, Route: true})
		if err != nil || snap.Version != 1 || snap.Positions["West"] != "reverse" || snap.Positions["East"] != "reverse" || snap.Positions["Far"] != "reverse" {
			t.Fatal(snap, err)
		}
		if before.Positions["West"] != "normal" {
			t.Fatal("mutated snapshot")
		}
	}
	for _, entries := range [][]int{{0}, {0, 2, 0}, {0, 4}, {7, 2}, {0, 2, 11}, {0, -1}, {0, 99}} {
		plan.Routes = []Route{{Name: "bad", Entries: entries}}
		if plan.validate() == nil {
			t.Fatal(entries)
		}
	}
}
