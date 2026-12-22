package throttle

import (
	"testing"
	"time"
)

func TestHandoff(t *testing.T) {
	var sim Simulator
	driver := Controller{User: "alex", Tab: "a", Expiry: time.Now().Add(time.Hour)}
	candidate := Controller{User: "casey", Tab: "b", Expiry: driver.Expiry}
	other := candidate
	other.Tab = "c"
	var state State
	speed := 35
	act := func(actor Controller, action string, ok bool) {
		t.Helper()
		var err error
		state, _, err = sim.Apply("77", actor, &Command{Action: action, Revision: state.Revision, Speed: &speed}, true, Settings{})
		if (err == nil) != ok {
			t.Fatalf("%s: %v", action, err)
		}
	}
	act(driver, "take", true)
	act(driver, "request", false)
	act(driver, "speed", true)
	act(candidate, "request", true)
	if !state.Requested || state.Mine {
		t.Fatal(state)
	}
	act(other, "request", false)
	if !state.Pending || state.Requested || state.Requester != "" {
		t.Fatal(state)
	}
	act(other, "cancel", false)
	act(candidate, "approve", false)
	act(driver, "approve", false)
	if state.Requester != "casey" || state.Speed != 35 {
		t.Fatal(state)
	}
	act(driver, "decline", true)
	act(candidate, "wait", true)
	if state.Outcome != "declined" || state.Owner != "alex" {
		t.Fatal(state)
	}
	act(candidate, "request", true)
	stale := state.Revision
	act(candidate, "cancel", true)
	act(other, "request", true)
	act(driver, "stop", true)
	if _, _, err := sim.Apply("77", driver, &Command{Action: "approve", Revision: stale}, true, Settings{}); err == nil {
		t.Fatal("accepted stale approval")
	}
	act(driver, "bell", true)
	act(driver, "approve", true)
	if state.Mine || state.Owner != "casey" || state.Bell || state.Pending {
		t.Fatal(state)
	}
	act(driver, "speed", false)
	act(candidate, "speed", false)
	act(other, "speed", true)
}

func TestHandoffLoss(t *testing.T) {
	for _, reason := range []string{"request timeout", "requester gone", "revoked", "driver gone", "emergency", "disconnect", "release"} {
		t.Run(reason, func(t *testing.T) {
			var sim Simulator
			revoked := make(chan struct{})
			a := Controller{User: "alex", Tab: "a", Expiry: time.Now().Add(time.Hour)}
			b := Controller{User: "casey", Tab: "b", Expiry: a.Expiry, Revoked: revoked}
			apply := func(actor Controller, action string, revision uint64) {
				t.Helper()
				if _, _, err := sim.Apply("77", actor, &Command{Action: action, Revision: revision}, true, Settings{}); err != nil {
					t.Fatal(err)
				}
			}
			apply(a, "take", 0)
			apply(b, "request", 1)
			c := sim.cabs["77"]
			deadline := c.deadline
			apply(b, "wait", 2)
			if c.deadline != deadline {
				t.Fatal("request extended driver lease")
			}
			switch reason {
			case "request timeout":
				c.pending.expires = time.Now()
			case "requester gone":
				c.pending.seenUntil = time.Now()
			case "revoked":
				close(revoked)
			case "driver gone":
				c.deadline = time.Now()
			default:
				apply(a, reason, 2)
			}
			sim.Tick()
			if c.pending != nil || c.driver == b {
				t.Fatal("request survived loss")
			}
			if _, _, err := sim.Apply("77", a, &Command{Action: "approve", Revision: c.Revision}, true, Settings{}); err == nil {
				t.Fatal("approved missing request")
			}
		})
	}
}

func TestHandoffAcrossSpeedUpdate(t *testing.T) {
	var sim Simulator
	a := Controller{User: "a", Tab: "a", Expiry: time.Now().Add(time.Hour)}
	b := Controller{User: "b", Tab: "b", Expiry: a.Expiry}
	speed := 10
	act := func(actor Controller, action string, revision uint64, ok bool) {
		t.Helper()
		_, _, err := sim.Apply("77", actor, &Command{Action: action, Revision: revision, Speed: &speed}, true, Settings{})
		if (err == nil) != ok {
			t.Fatalf("%s: %v", action, err)
		}
	}
	act(a, "take", 0, true)
	act(a, "speed", 1, true)
	act(b, "request", 1, true)
	act(a, "bell", 3, true)
	act(b, "cancel", 3, true)
	act(b, "request", 1, false)
	act(b, "request", 5, true)
	act(b, "cancel", 3, false)
	act(a, "stop", 6, true)
	act(a, "approve", 7, true)
	act(a, "request", 7, false)
}
