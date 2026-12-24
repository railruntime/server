package layout

import "testing"

func TestInterlockingResources(t *testing.T) {
	d := Drawing{Segments: []Segment{{Block: "Main"}, {Block: "Main"}, {Block: "Yard"}, {}}, Routes: []Route{
		{Name: "A", Entries: []int{0}, Group: "Crossing"},
		{Name: "opposite", Entries: []int{1}},
		{Name: "shared block", Entries: []int{2}},
		{Name: "crossing", Entries: []int{4}, Group: "crossing"},
		{Name: "parallel", Entries: []int{4}},
		{Name: "unassigned", Entries: []int{6}},
		{Name: "shared points", Entries: []int{4}},
	}}
	sim := Detectors{positions: map[string]string{"SW": "normal"}, locked: map[string]bool{"A": true}}
	settings := map[string]map[string]string{"A": {"SW": "normal"}, "shared points": {"SW": "normal"}}
	status, _ := sim.interlocking(d, settings, []BlockReading{{Name: "Main", State: "clear"}, {Name: "Yard", State: "clear"}})
	for _, r := range d.Routes {
		allowed := r.Name == "A" || r.Name == "parallel"
		if (status[r.Name].Reason == "") != allowed {
			t.Fatal(r, status[r.Name])
		}
	}
}

func TestConcurrentRouteRequests(t *testing.T) {
	joint := Point{4, 4}
	d := Drawing{Segments: []Segment{
		{A: Point{1, 4}, B: joint}, {A: joint, B: Point{8, 4}}, {A: joint, B: Point{7, 6}},
	}, Turnouts: []Turnout{{Name: "Points", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
		Routes: []Route{{Name: "Main", Entries: []int{0, 2}, AllowUnassigned: true}, {Name: "Siding", Entries: []int{0, 4}, AllowUnassigned: true}}}
	var sim Detectors
	done := make(chan error, 2)
	for _, r := range d.Routes {
		go func(name string) {
			_, err := sim.evaluate(1, d, nil, &TurnoutInput{Route: true, Name: name, Revision: 1})
			done <- err
		}(r.Name)
	}
	first, second := <-done, <-done
	if (first == nil) == (second == nil) {
		t.Fatal(first, second)
	}
	snapshot, err := sim.evaluate(1, d, nil, nil)
	winner := snapshot.LockedTurnouts["Points"]
	if err != nil || snapshot.Version != 1 || !snapshot.Interlocking[winner].Locked || snapshot.Positions["Points"] != snapshot.Routes[winner]["Points"] {
		t.Fatal(snapshot, err)
	}
}
