package throttle

import (
	"testing"
	"time"
)

func TestMomentum(t *testing.T) {
	start := time.Now()
	c := cab{State: State{Performance: Performance{Maximum: 70, Acceleration: 10, Braking: 20, Momentum: true}}}
	c.aim(60, start)
	c.advance(start.Add(550 * time.Millisecond))
	if c.Speed != 5 || c.Frame != 1 || c.Revision != 0 {
		t.Fatal(c.State)
	}
	c.aim(70, start.Add(550*time.Millisecond))
	c.advance(start.Add(time.Second))
	if c.Speed != 10 {
		t.Fatal(c.State)
	}
	c.aim(0, start.Add(time.Second))
	c.advance(start.Add(1200 * time.Millisecond))
	if c.Speed != 6 {
		t.Fatal(c.State)
	}
	c.advance(start.Add(2 * time.Second))
	if c.Speed != 0 {
		t.Fatal(c.State)
	}
	c.aim(35, start.Add(2*time.Second))
	c.advance(start.Add(10 * time.Second))
	if c.Speed != 35 {
		t.Fatal(c.State)
	}
	c.stop()
	c.advance(start.Add(time.Minute))
	if c.Target != 0 || c.Speed != 0 {
		t.Fatal(c.State)
	}
}

func TestPerformanceGuards(t *testing.T) {
	var sim Simulator
	driver := Controller{User: "driver", Tab: "a", Expiry: time.Now().Add(time.Hour)}
	perf := Performance{Maximum: 35, Acceleration: 1, Braking: 1, Momentum: true}
	var state State
	act := func(cmd Command, ok bool) {
		t.Helper()
		cmd.Revision = state.Revision
		next, _, err := sim.Apply("77", driver, &cmd, true, Settings{Performance: &perf})
		if (err == nil) != ok {
			t.Fatalf("%s: %v", cmd.Action, err)
		}
		state = next
	}
	act(Command{Action: "take"}, true)
	speed := 36
	act(Command{Action: "speed", Speed: &speed}, false)
	speed = 35
	act(Command{Action: "speed", Speed: &speed}, true)
	if state.Speed != 0 || state.Target != 35 {
		t.Fatal(state)
	}
	act(Command{Action: "reverse"}, false)
	act(Command{Action: "release"}, false)
	sim.cabs["77"].started = time.Now().Add(-10 * time.Second)
	act(Command{Action: "stop"}, true)
	if state.Speed == 0 || state.Target != 0 {
		t.Fatal(state)
	}
	act(Command{Action: "release"}, false)
	act(Command{Action: "emergency"}, true)
	if state.Speed != 0 || state.Target != 0 {
		t.Fatal(state)
	}
}

func TestPresetResponse(t *testing.T) {
	seen := map[string]bool{}
	for _, preset := range PerformancePresets() {
		p := preset.Performance
		if seen[preset.ID] || preset.ID == "" || preset.Name == "" || p.Validate() != nil {
			t.Fatal(preset)
		}
		seen[preset.ID] = true
		c := cab{State: State{Performance: p}}
		start := time.Unix(0, 0)
		c.aim(p.Maximum, start)
		if preset.ID == "default" {
			if p != DefaultPerformance() || c.Speed != 100 {
				t.Fatal("default should be instant")
			}
			continue
		}
		c.advance(start.Add(time.Second))
		if !p.Momentum || c.Speed != p.Acceleration {
			t.Fatal("acceleration", preset, c.Speed)
		}
		limit := start.Add(100 * time.Second)
		c.advance(limit)
		if c.Speed != p.Maximum {
			t.Fatal("limit", preset, c.Speed)
		}
		c.aim(0, limit)
		c.advance(limit.Add(time.Second))
		if c.Speed != max(0, p.Maximum-p.Braking) {
			t.Fatal("braking", preset, c.Speed)
		}
		c.stop()
		c.advance(limit.Add(2 * time.Second))
		if c.Speed != 0 || c.Target != 0 {
			t.Fatal("emergency stop", preset)
		}
	}
}
