package layout

import (
	"slices"
	"testing"
)

func TestTopology(t *testing.T) {
	line := func(a, b Point) Segment { return Segment{Kind: "straight", A: a, B: b} }
	a, b, c, d := Point{1, 5}, Point{5, 5}, Point{9, 5}, Point{8, 8}
	plan := Drawing{Width: 10, Height: 10, Grid: 1, Scale: 100, Pins: map[string]Point{}, Segments: []Segment{line(a, b), line(b, c), line(d, b), line(Point{3, 1}, Point{3, 9})}}
	check := func(port int, reason string, path ...int) {
		t.Helper()
		result, err := (TraceRequest{Drawing: plan, Start: &port}).Trace()
		if err != nil || result.Reason != reason || !slices.Equal(path, result.Segments) {
			t.Fatalf("from %d: %+v %v", port, result, err)
		}
	}
	check(0, "junction", 0)
	check(6, "end", 3)
	normal := Turnout{Name: "West", Common: 1, Through: 2, Branch: 5, Position: "normal"}
	plan.Turnouts = []Turnout{normal}
	check(0, "end", 0, 1)
	check(3, "end", 1, 0)
	check(4, "blocked", 2)
	plan.Turnouts[0].Position = "reverse"
	check(0, "end", 0, 2)
	check(4, "end", 2, 0)
	check(3, "blocked", 1)
	for _, invalid := range []Turnout{{Name: "West", Common: 1, Through: 2, Branch: 6, Position: "normal"}, {Name: "West", Common: 1, Through: 1, Branch: 2, Position: "normal"}, {Name: "West", Common: 1, Through: 2, Branch: 5, Position: "unknown"}, {Name: "West", Common: -1, Through: 2, Branch: 5, Position: "normal"}} {
		plan.Turnouts = []Turnout{invalid}
		if plan.validate() == nil {
			t.Fatal(invalid)
		}
	}
	plan.Turnouts = []Turnout{normal, normal}
	if plan.validate() == nil {
		t.Fatal("duplicate turnout")
	}
	plan.Turnouts = nil
	plan.Segments = []Segment{line(a, b), line(b, c), line(c, a)}
	check(0, "loop", 0, 1, 2)
	check(1, "loop", 0, 2, 1)
}
