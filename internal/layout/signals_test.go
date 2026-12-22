package layout

import "testing"

func TestSignalRules(t *testing.T) {
	d := Drawing{Width: 10, Height: 10, Segments: []Segment{{Block: "A"}, {Block: "B"}}, Turnouts: []Turnout{{Name: "East"}}}
	s := Signal{"Home", Point{2, 4}, "A", "B", "East", "normal"}
	d.Signals = []Signal{s, {Name: "Starter", Block: "B"}}
	if err := d.validateSignals(); err != nil {
		t.Fatal(err)
	}
	for _, edit := range []func(*Signal){
		func(s *Signal) { s.Name = "starter" }, func(s *Signal) { s.At.X = 11 }, func(s *Signal) { s.Block = "C" }, func(s *Signal) { s.Next = "A" }, func(s *Signal) { s.Next = "C" }, func(s *Signal) { s.Turnout = "West" }, func(s *Signal) { s.Position = "" }, func(s *Signal) { s.Turnout = "" }} {
		bad := s
		edit(&bad)
		d.Signals[0] = bad
		if d.validateSignals() == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}
