package layout

import "testing"

func TestSimulatedDetection(t *testing.T) {
	var sim Detectors
	segments := []Segment{{Block: "Yard", Section: "West"}, {Block: "Yard", Section: "East"}, {Block: "Main", Section: "West"}, {Block: "Main"}}
	var v int64
	set := func(block, section, state, expected string) {
		t.Helper()
		d, err := sim.evaluate(3, Drawing{Segments: segments}, &DetectorInput{Revision: 3, Version: v, Block: block, Section: section, State: state}, nil)
		if err != nil {
			t.Fatal(err)
		}
		v = d.Version
		if d.Blocks[0].State != expected || d.Blocks[1].State != "unknown" || d.Blocks[1].Uncovered != 1 {
			t.Fatal(d)
		}
	}
	set("Yard", "West", "clear", "unknown")
	set("Yard", "East", "clear", "clear")
	set("Main", "West", "clear", "clear")
	set("Yard", "West", "occupied", "occupied")
	set("Yard", "East", "unknown", "occupied")
	for _, in := range []DetectorInput{{Revision: 3, Version: 0, Block: "Yard", Section: "West", State: "clear"}, {Revision: 2, Version: v, Block: "Yard", Section: "West", State: "clear"}, {Revision: 3, Version: v, Block: "Main", Section: "", State: "clear"}, {Revision: 3, Version: v, Block: "Yard", Section: "West", State: "bad"}} {
		if _, err := sim.evaluate(3, Drawing{Segments: segments}, &in, nil); err == nil {
			t.Fatal(in)
		}
	}
	d, err := sim.evaluate(4, Drawing{Segments: segments}, nil, nil)
	if err != nil || d.Blocks[0].State != "unknown" || d.Version != 0 {
		t.Fatal(d, err)
	}
}
func TestBlockNames(t *testing.T) {
	for _, segments := range [][]Segment{{{Section: "X"}}, {{Block: "Main"}, {Block: "main"}}, {{Block: "Main", Section: "X"}, {Block: "Main", Section: "x"}}} {
		if (Drawing{Segments: segments}).validateBlocks() == nil {
			t.Fatal(segments)
		}
	}
}
