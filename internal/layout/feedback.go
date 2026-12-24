package layout

import "time"

// TurnoutSimulation is scoped to a single in-memory drawing revision.
type TurnoutSimulation struct {
	DelayMS int    `json:"delayMs"`
	Fault   string `json:"fault"`
}

type TurnoutFeedback struct {
	Acknowledged bool `json:"acknowledged,omitempty"`
	TurnoutSimulation
	Requested string `json:"requested,omitempty"`
	Moving    bool   `json:"moving"`
	last      string
}

func (sim *Detectors) configure(name, owner string, config TurnoutSimulation) error {
	if config.DelayMS < 0 || config.DelayMS > 30000 ||
		(config.Fault != "none" && config.Fault != "stuck" && config.Fault != "offline") {
		return Invalid("Choose a delay from 0 to 30000 ms and a supported turnout fault.")
	}
	f := sim.feedback[name]
	if f.Moving || sim.trains[owner] != nil {
		return Conflict("Wait for travel to finish and remove the train before changing feedback.")
	}
	f.TurnoutSimulation = config
	sim.feedback[name] = f
	// Restoring the sensor reports the actual points without retrying a throw.
	sim.positions[name] = f.last
	if config.Fault == "offline" {
		sim.positions[name] = "unknown"
		if p, ok := sim.progress[owner]; ok && p.Fault == "" {
			p.Fault = "Turnout feedback lost."
			sim.progress[owner] = p
		}
	}
	return nil
}

func (sim *Detectors) throw(name, target string, now time.Time) {
	f := sim.feedback[name]
	f.Requested = target
	key := HubTarget{Turnout: name}
	if sim.external(key) {
		c := sim.bindings[key]
		c.hub.peer.request++
		c.request = c.hub.peer.request
		f.Acknowledged = false
		c.deadline = now.Add(10 * time.Second)
		f.Moving = true
		sim.positions[name] = "unknown"
		sim.feedback[name] = f
		return
	}
	f.Moving = f.DelayMS > 0
	if f.Moving {
		sim.pendingThrows[name] = now.Add(time.Duration(f.DelayMS) * time.Millisecond)
		sim.positions[name] = "unknown"
		sim.feedback[name] = f
	} else {
		sim.finishThrow(name, f, now)
	}
}

func (sim *Detectors) finishThrow(name string, f TurnoutFeedback, now time.Time) {
	if f.Fault != "stuck" {
		f.last = f.Requested
	}
	f.Moving = false
	delete(sim.pendingThrows, name)
	if sim.report(HubTarget{Turnout: name}, f.last, now) {
		sim.positions[name] = f.last
	}
	sim.feedback[name] = f
}

// A lock reserves resources while a throw is pending. Only a confirmed
// alignment permits starting a train. A known mismatch can be cancelled.
func (sim *Detectors) alignment(settings map[string]string, locked bool) (string, bool) {
	mismatch := ""
	for name, target := range settings {
		if sim.feedback[name].Moving {
			return name + " is moving to " + sim.feedback[name].Requested + ".", false
		}
		if sim.positions[name] == "unknown" {
			return name + " has no position feedback.", false
		}
		if locked && sim.positions[name] != target {
			mismatch = name + " reports " + sim.positions[name] + ". Expected " + target + "."
		}
	}
	return mismatch, true
}

// Called by the real-time layout ticker while holding sim.mu.
func (sim *Detectors) finishDueThrows(now time.Time) bool {
	changed := false
	for name, due := range sim.pendingThrows {
		if !now.Before(due) {
			sim.finishThrow(name, sim.feedback[name], now)
			changed = true
		}
	}
	if changed {
		sim.version++
	}
	return changed
}
