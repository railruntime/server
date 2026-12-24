// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"errors"
	"testing"
	"time"
)

func TestRejectedWiringWrite(t *testing.T) {
	var sim Detectors
	d := Drawing{Segments: []Segment{{Block: "Main", Section: "A"}}}
	d.legacyIDs(1)
	if _, err := sim.evaluate(1, d, nil, nil); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	failure := errors.New("write failed")
	store := &hubStorage{write: func(w wiring) error { return failure }}
	check := func(cmd HubCommand, ok bool) {
		t.Helper()
		if ok {
			if err := sim.manageHub(cmd, now, nil); err != nil {
				t.Fatal(err)
			}
		} else if err := sim.manageHub(cmd, now, store); !errors.Is(err, failure) {
			t.Fatal(err)
		}
	}
	create := HubCommand{Name: "East", Action: "create"}
	check(create, false)
	if len(sim.hubs) != 0 {
		t.Fatal("created hub after failed write")
	}
	check(create, true)
	id := sim.hubViews(now)[0].ID
	check(HubCommand{ID: id, Action: "remove"}, false)
	target := HubTarget{Block: "Main", Section: "A"}
	bind := HubCommand{ID: id, Action: "bind", Channel: 1, Target: target}
	k := sectionKey{"Main", "A"}
	sim.readings[k] = "occupied"
	check(bind, false)
	if len(sim.bindings) != 0 || sim.readings[k] != "occupied" {
		t.Fatal("failed bind changed readings")
	}
	check(bind, true)
	check(HubCommand{ID: id, Action: "unbind", Channel: 1}, false)
	if len(sim.bindings) != 1 || sim.bindings[target] != sim.hubs[id].channels[1] {
		t.Fatal("lost existing binding")
	}
}

func TestReorderKeepsTurnoutLegs(t *testing.T) {
	d := Drawing{Segments: []Segment{{ID: "a"}, {ID: "b"}, {ID: "c"}}, Turnouts: []Turnout{{Name: "Turnout", ID: "t", Common: 1, Through: 2, Branch: 4}}}
	ref := d.equipment()[HubTarget{Turnout: "Turnout"}]
	w := wiring{{Channels: []savedChannel{{equipmentRef: ref}}}}
	d.Segments[1], d.Segments[2] = d.Segments[2], d.Segments[1]
	d.Turnouts[0].Through, d.Turnouts[0].Branch = 4, 2
	w.reconcile(d)
	if w[0].Channels[0].Review != "" {
		t.Fatal("array order changed wiring")
	}
	d.Turnouts[0].Through, d.Turnouts[0].Branch = 2, 4
	w.reconcile(d)
	if w[0].Channels[0].Review != "changed" {
		t.Fatal("leg swap not flagged")
	}
}
