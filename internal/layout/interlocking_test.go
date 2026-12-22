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
	sim := Detectors{locked: map[string]bool{"A": true}}
	settings := map[string]map[string]string{"A": {"SW": "normal"}, "shared points": {"SW": "normal"}}
	status, _ := sim.interlocking(d, settings, []BlockReading{{Name: "Main", State: "clear"}, {Name: "Yard", State: "clear"}})
	for _, r := range d.Routes {
		allowed := r.Name == "A" || r.Name == "parallel"
		if (status[r.Name].Reason == "") != allowed {
			t.Fatal(r, status[r.Name])
		}
	}
}
