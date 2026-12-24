package layout

import "testing"

func TestAutomaticRelease(t *testing.T) {
	for _, tc := range []struct {
		name, mode, events string
		released, fault    bool
	}{
		{"ordered", "sequence", "AaBb", true, false},
		{"overlap", "overlap", "ABab", true, false},
		{"duplicate", "sequence", "AAaBBbb", true, false},
		{"partial", "sequence", "Aa", false, false},
		{"manual", "", "ABab", false, false},
		{"gap", "overlap", "AaBb", false, true},
		{"lost", "sequence", "A?aBb", false, true},
		{"unexpected", "sequence", "BbAaBb", false, true},
		{"wrong clearing", "sequence", "ABba", false, true},
		{"reentry", "sequence", "AaAaBb", false, true},
		{"other section in same block", "sequence", "ACcaBb", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			joint := Point{3, 3}
			d := Drawing{Segments: []Segment{
				{A: Point{1, 3}, B: joint, Block: "Main", Section: "A"},
				{A: joint, B: Point{5, 3}, Block: "Main", Section: "B"},
				{A: joint, B: Point{5, 4}, Block: "Main", Section: "C"}},
				Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "reverse"}},
				Routes:   []Route{{Name: "Line", Entries: []int{0, 2}, ReleaseMode: tc.mode}}}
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
			set := func(section, state string) {
				apply(&DetectorInput{Revision: 1, Version: snap.Version, Block: "Main", Section: section, State: state}, nil)
			}
			lock := func(release bool) {
				apply(nil, &TurnoutInput{Route: true, Name: "Line", Revision: 1, Version: snap.Version, Release: release})
			}
			for _, s := range []string{"A", "B", "C"} {
				set(s, "clear")
			}
			lock(false)
			for _, event := range tc.events {
				switch event {
				case '?':
					set("A", "unknown")
				case 'a', 'b', 'c':
					set(string(event-'a'+'A'), "clear")
				default:
					set(string(event), "occupied")
				}
			}
			status := snap.Interlocking["Line"]
			if status.Locked == tc.released || snap.Positions["SW"] != "normal" || (snap.LockedTurnouts["SW"] == "") == status.Locked {
				t.Fatal(snap)
			}
			if tc.mode == "" {
				if status.Progress != nil {
					t.Fatal(status)
				}
				return
			}
			p := status.Progress
			if p == nil || p.Released != tc.released || (p.Fault != "") != tc.fault {
				t.Fatal(p)
			}
			if status.Locked {
				lock(true)
			}
			lock(false)
			if p := snap.Interlocking["Line"].Progress; p == nil || *p != (ReleaseProgress{Total: 2}) {
				t.Fatal(p)
			}
		})
	}
}

func TestReleaseSequence(t *testing.T) {
	segments := []Segment{{Block: "Main", Section: "A"}, {Block: "Main", Section: "A"}, {Block: "Yard", Section: "A"}, {}}
	r := Route{ReleaseMode: "sequence", Entries: []int{5, 3, 1}}
	keys, err := r.sequence(segments)
	if err != nil || len(keys) != 2 || keys[0].block != "Yard" {
		t.Fatal(keys, err)
	}
	for _, entries := range [][]int{{0, 2}, {0, 4, 2}, {0, 4, 6}} {
		r.Entries = entries
		if _, err := r.sequence(segments); err == nil {
			t.Fatal(entries)
		}
	}
	r.Entries = []int{0, 4}
	r.AllowUnassigned = true
	if _, err := r.sequence(segments); err == nil {
		t.Fatal("permissive coverage accepted")
	}
}
