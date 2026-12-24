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

func TestCalibratedLayoutLease(t *testing.T) {
	var sim Simulator
	actor := Controller{User: "a", Tab: "b", Expiry: time.Now().Add(time.Hour)}
	k := &Calibration{Curve: []int{18, 50, 75, 100}, Minimum: 6, Reverse: -10}
	p := Performance{Maximum: 40, Acceleration: 10, Braking: 20}
	settings := Settings{Calibration: k, Performance: &p}
	var state State
	run := func(action string, demand, want int) {
		t.Helper()
		next, _, err := sim.Apply("1", actor, &Command{Revision: state.Revision, Action: action, Speed: &demand}, true, settings)
		if err != nil || next.Speed != want || next.SpeedGoal != want || next.Target != demand {
			t.Fatal(action, next, err)
		}
		state = next
	}
	run("take", 0, 0)
	run("speed", 1, 6)
	run("speed", 25, 18)
	run("speed", 40, 37)
	run("stop", 0, 0)
	run("reverse", 0, 0)
	settings.Calibration = nil
	run("speed", 25, 16)
	run("stop", 0, 0)
	run("release", 0, 0)
	run("take", 0, 0)
	run("speed", 25, 25)
}

func TestCalibrationBeforeMomentum(t *testing.T) {
	c := cab{calibration: &Calibration{Curve: []int{18, 50, 75, 100}, Minimum: 6, Forward: 20}, State: State{Performance: Performance{Maximum: 50, Acceleration: 10, Braking: 20, Momentum: true}}}
	now := time.Now()
	c.aim(50, now)
	c.advance(now.Add(6 * time.Second))
	if c.Speed != 50 {
		t.Fatal(c.Speed)
	}
	c.aim(25, now.Add(6*time.Second))
	c.advance(now.Add(7 * time.Second))
	if c.Speed != 30 {
		t.Fatal(c.Speed)
	}
	c.advance(now.Add(8 * time.Second))
	if c.Speed != 22 {
		t.Fatal(c.Speed)
	}
	c.stop()
	c.advance(now.Add(9 * time.Second))
	if c.Speed != 0 {
		t.Fatal(c.Speed)
	}
}

func TestConsistIndependentCurvesAndBraking(t *testing.T) {
	var s Simulator
	settings := Settings{Members: []Member{
		{Unit: Unit{ID: "lead"}},
		{Unit: Unit{ID: "helper", Trim: 10, Reversed: true}, Performance: &Performance{Maximum: 40, Acceleration: 10, Braking: 5, Momentum: true}, Calibration: &Calibration{Curve: []int{25, 50, 75, 100}, Reverse: -20}},
	}}
	driver := Controller{User: "alex", Tab: "a", Expiry: time.Now().Add(time.Hour)}
	state, _, _ := s.Apply("consist:x", driver, nil, true, settings)
	if state.Performance.Maximum != 36 {
		t.Fatal(state)
	}
	state, _, err := s.Apply("consist:x", driver, &Command{Action: "take", Revision: state.Revision}, true, settings)
	if err != nil {
		t.Fatal(err)
	}
	c := s.cabs["consist:x"]
	start := time.Now()
	c.aim(20, start)
	c.advance(start.Add(time.Second))
	units := s.Live()["consist:x"].Units
	if units[0].Speed != 20 || units[1].Speed != 10 || units[1].Target != 22 || units[1].SpeedGoal != 18 || !units[1].Reverse || c.Speed != 15 {
		t.Fatal(units, c.Speed)
	}
	c.aim(0, start.Add(time.Second))
	c.advance(start.Add(2800 * time.Millisecond))
	if c.Speed != 1 || c.unitReading(0).Speed != 0 || c.unitReading(1).Speed != 1 {
		t.Fatal(c.State)
	}
	if s.execute(c, driver, Command{Action: "reverse", Revision: state.Revision}, start.Add(2800*time.Millisecond)) == nil {
		t.Fatal("early reversal")
	}
	c.advance(start.Add(3 * time.Second))
	if c.Speed != 0 {
		t.Fatal("braking")
	}
	c.Reverse = true
	c.aim(20, start.Add(4*time.Second))
	if c.unitReading(1).SpeedGoal != 22 || c.unitReading(1).Reverse {
		t.Fatal("direction gain")
	}
	c.stop()
	c.advance(start.Add(time.Minute))
	if c.Speed != 0 || c.unitReading(1).Target != 0 {
		t.Fatal("emergency stop")
	}
}
