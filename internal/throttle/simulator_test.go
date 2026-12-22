package throttle

import (
	"testing"
	"time"
)

func TestControl(t *testing.T) {
	var sim Simulator
	revoked := make(chan struct{})
	a := Controller{"alex", "tab1", revoked, time.Now().Add(time.Hour)}
	b := a
	b.Tab = "tab2"
	var state State
	speed := 40
	act := func(actor Controller, action string, ok bool) {
		t.Helper()
		next, _, err := sim.Apply("77", actor, &Command{Action: action, Revision: state.Revision, Speed: &speed}, true, Settings{})
		if (err == nil) != ok {
			t.Fatalf("%s: %v", action, err)
		}
		state = next
	}
	act(a, "take", true)
	act(b, "take", false)
	act(b, "heartbeat", false)
	act(b, "speed", false)
	act(a, "speed", true)
	act(a, "reverse", false)
	act(a, "release", false)
	act(b, "emergency", true)
	if state.Speed != 0 || !state.Emergency {
		t.Fatal(state)
	}
	act(a, "speed", false)
	act(b, "reset", false)
	act(a, "reset", true)
	act(a, "release", true)
	act(b, "take", true)
	act(b, "whistle", true)
	sim.cabs["77"].until[2] = time.Now()
	if !sim.Tick() || sim.cabs["77"].Active[2] {
		t.Fatal("whistle stuck")
	}
	act(b, "speed", false) // stale revision
	act(b, "speed", true)
	act(b, "disconnect", true)
	if state.Speed != 0 || state.Mine || state.Connected {
		t.Fatal(state)
	}
	act(a, "take", false)
	act(a, "connect", true)
	for _, reason := range []string{"timeout", "maintenance", "logout"} {
		act(a, "take", true)
		act(a, "bell", true)
		act(a, "speed", true)
		switch reason {
		case "timeout":
			sim.cabs["77"].deadline = time.Now()
			sim.Tick()
		case "maintenance":
			sim.Apply("77", a, nil, false, Settings{})
		case "logout":
			close(revoked)
			sim.Tick()
		}
		act(a, "heartbeat", false)
		if state.Owner != "" || state.Speed != 0 || state.Bell {
			t.Fatal(reason, state)
		}
	}
}

func TestConcurrentTake(t *testing.T) {
	var sim Simulator
	wins := make(chan bool, 2)
	for _, tab := range []string{"first", "second"} {
		go func() {
			actor := Controller{User: "alex", Tab: tab, Expiry: time.Now().Add(time.Hour)}
			state, _, err := sim.Apply("77", actor, &Command{Action: "take"}, true, Settings{})
			wins <- err == nil && state.Mine
		}()
	}
	if <-wins == <-wins {
		t.Fatal("expected exactly one driver")
	}
}

func TestFunctions(t *testing.T) {
	var sim Simulator
	driver := Controller{User: "alex", Tab: "tab", Expiry: time.Now().Add(time.Hour)}
	var state State
	apply := func(cmd Command, ok bool) {
		t.Helper()
		cmd.Revision = state.Revision
		next, _, err := sim.Apply("a", driver, &cmd, true, Settings{})
		if (err == nil) != ok {
			t.Fatalf("%s: %v", cmd.Action, err)
		}
		state = next
	}
	apply(Command{Action: "take"}, true)
	apply(Command{Action: "smoke"}, false)
	p := DefaultProfile()
	p[4] = Function{Label: "Bell", Enabled: true, Pulse: true}
	saves := 0
	config := Command{Action: "configure", Profile: p, Save: func(Profile, Performance) error { saves++; return nil }}
	apply(config, false)
	p[4].Label = "Steam"
	speed := 10
	apply(Command{Action: "speed", Speed: &speed}, true)
	apply(config, false)
	apply(Command{Action: "stop"}, true)
	apply(Command{Action: "light"}, true)
	apply(config, true)
	if saves != 1 || state.Active[0] {
		t.Fatal(state)
	}
	apply(Command{Action: "smoke"}, true)
	apply(Command{Action: "bell"}, true)
	sim.cabs["a"].until[4] = time.Now()
	if !sim.Tick() || sim.cabs["a"].Active[4] || !sim.cabs["a"].Active[1] {
		t.Fatal("independent pulse")
	}
}

func TestOutputEffects(t *testing.T) {
	p := DefaultProfile()
	for _, f := range []Function{{Behavior: "invalid"}, {Brightness: 101}, {IntervalMs: 99}, {IntervalMs: 5001}, {Behavior: "alternate", Partner: 1}, {Behavior: "alternate", Partner: 2}, {Behavior: "alternate"}, {Behavior: "flash", Partner: 8}} {
		f.Enabled = true
		f.Label = "Lamp"
		p[0] = f
		if p.Validate() == nil {
			t.Fatalf("accepted %+v", f)
		}
	}
	p[0] = Function{Label: "Lamp", Enabled: true, Behavior: "alternate", Partner: 8, Brightness: 75, IntervalMs: 250}
	if err := p.Validate(); err != nil {
		t.Fatal(err)
	}
	p[7].Enabled = true
	if p.Validate() == nil {
		t.Fatal("shared alternating channel")
	}
}

func TestOutputMapping(t *testing.T) {
	p := DefaultProfile()
	if p[0].Channel(0) != 1 || p[7].Channel(7) != 8 {
		t.Fatal("legacy routing")
	}
	for _, bad := range []int{-1, 2, 9} {
		p[0].Output = bad
		if p.Validate() == nil {
			t.Fatalf("accepted channel %d", bad)
		}
	}
	p[0].Output = 8
	if err := p.Validate(); err != nil {
		t.Fatal(err)
	}
	p[7].Enabled = true
	if p.Validate() == nil {
		t.Fatal("re-enabled duplicate channel")
	}
	p[7].Output = 1
	if err := p.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestConfigurablePulse(t *testing.T) {
	p := DefaultProfile()
	p[2].PulseMs = 0
	if p.Validate() != nil || p[2].PulseMs != 1000 {
		t.Fatal("legacy pulse should default to one second")
	}
	for _, ms := range []int{-1, 99, 5001} {
		p[2].PulseMs = ms
		if p.Validate() == nil {
			t.Fatal("invalid pulse accepted", ms)
		}
	}
	p[2].PulseMs = 2200
	p[1].Enabled = false
	c := cab{State: State{Profile: p}}
	now := time.Now()
	if c.trigger("whistle", now) != nil || !c.until[2].Equal(now.Add(2200*time.Millisecond)) {
		t.Fatal("pulse timing")
	}
	if c.trigger("bell", now) == nil {
		t.Fatal("disabled slot accepted")
	}
}

func TestIdleProfileSave(t *testing.T) {
	var sim Simulator
	p := DefaultProfile()
	p[0].Label = "Ditch lights"
	save := func(Profile, Performance) error { return nil }
	if err := sim.SaveIdleSettings("loco", Settings{}, Settings{Profile: p}, save); err != nil {
		t.Fatal(err)
	}
	if sim.cabs["loco"].Profile[0].Label != "Ditch lights" {
		t.Fatal("cached profile stale")
	}
	sim.cabs["loco"].saving = true
	if sim.SaveIdleSettings("loco", Settings{}, Settings{Profile: p}, save) == nil {
		t.Fatal("simultaneous edits")
	}
}
