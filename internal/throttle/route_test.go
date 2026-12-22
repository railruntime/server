package throttle

import (
	"testing"
	"time"
)

func TestRouteCabControl(t *testing.T) {
	var sim Simulator
	revoked := make(chan struct{})
	actor := Controller{"crew", "driver", revoked, time.Now().Add(time.Hour)}
	other := actor
	other.Tab = "other"
	var state State
	act := func(action string) {
		speed := 45
		var err error
		state, _, err = sim.Apply("77", actor, &Command{Action: action, Revision: state.Revision, Speed: &speed}, true, Settings{})
		if err != nil {
			t.Fatal(action, err)
		}
	}
	act("take")
	if !sim.CanPlace("77", actor) || sim.CanPlace("77", other) {
		t.Fatal("placement ownership")
	}
	act("speed")
	if sim.CanPlace("77", actor) {
		t.Fatal("moving")
	}
	if v, _ := sim.RouteSpeed("77", []string{"77"}, 0); v != 45 {
		t.Fatal(v)
	}
	act("emergency")
	if v, _ := sim.RouteSpeed("77", []string{"77"}, 0); v != 0 || sim.CanPlace("77", actor) {
		t.Fatal("emergency")
	}
	act("reset")
	act("reverse")
	act("speed")
	if v, _ := sim.RouteSpeed("77", []string{"77"}, 0); v != -45 {
		t.Fatal(v)
	}
	if v, changed := sim.RouteSpeed("77", []string{"77"}, -1); v != 0 || !changed {
		t.Fatal(v)
	}
	if got := sim.Live()["77"]; got.Target != 0 || got.Speed != 0 {
		t.Fatal(got)
	}
	state.Revision++
	act("speed")
	close(revoked)
	if v, _ := sim.RouteSpeed("77", []string{"77"}, 0); v != 0 {
		t.Fatal("revoked driver moved")
	}
}
