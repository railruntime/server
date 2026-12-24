// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"sort"
	"time"
)

// Optional settings for a single simulated section. Expiry is measured from
// observation, including travel time, independently of the economy clock.
type SensorSimulation struct {
	DelayMS  int    `json:"delayMs"`
	ExpireMS int    `json:"expireMs"`
	Fault    string `json:"fault"`
}

type SensorReport struct {
	SensorSimulation
	Status string `json:"status"`
	Input  string `json:"input"`
}

type sensor struct {
	SensorReport
	dropNext     bool
	due, expires time.Time
	order        uint64
}

func (sim *Detectors) configureSensor(d Drawing, key sectionKey, cfg SensorSimulation) error {
	if cfg.DelayMS < 0 || cfg.DelayMS > 30000 || cfg.ExpireMS < 0 || cfg.ExpireMS > 300000 ||
		(cfg.Fault != "none" && cfg.Fault != "intermittent" && cfg.Fault != "stuck") {
		return Invalid("Choose a supported detector fault, delay up to 30 seconds and expiry up to 5 minutes.")
	}
	// Reconfiguration invalidates all previous evidence. A forced occupied
	// indication must not count as a train entering an automatic release sequence.
	delete(sim.sensors, key)
	sim.setReading(d, key, "unknown")
	if cfg == (SensorSimulation{Fault: "none"}) {
		return nil
	}
	s := &sensor{SensorReport: SensorReport{SensorSimulation: cfg, Status: "waiting", Input: "unknown"}}
	sim.sensors[key] = s
	if cfg.Fault == "stuck" {
		s.Status = "stuck"
		sim.readings[key] = "occupied"
	}
	return nil
}

func (sim *Detectors) observeSection(d Drawing, key sectionKey, state string, now time.Time) {
	if sim.external(HubTarget{Block: key.block, Section: key.section}) || !sim.report(HubTarget{Block: key.block, Section: key.section}, state, now) {
		return
	}
	s := sim.sensors[key]
	if s == nil {
		sim.setReading(d, key, state)
		return
	}
	s.Input = state
	if s.Fault == "stuck" {
		return
	}
	if s.Status == "pending" {
		// A missed transition makes the order of passage uncertain.
		sim.setReading(d, key, "unknown")
	}
	s.due, s.expires = time.Time{}, time.Time{}
	if state == "unknown" {
		s.Status = "waiting"
		sim.setReading(d, key, state)
		return
	}
	if s.Fault == "intermittent" {
		s.dropNext = !s.dropNext
		if !s.dropNext {
			s.Status = "dropped"
			sim.setReading(d, key, "unknown")
			return
		}
	}
	if s.ExpireMS > 0 {
		s.expires = now.Add(time.Duration(s.ExpireMS) * time.Millisecond)
	}
	if s.DelayMS > 0 {
		sim.sampleOrder++
		s.order = sim.sampleOrder
		s.due = now.Add(time.Duration(s.DelayMS) * time.Millisecond)
		s.Status = "pending"
		return
	}
	s.Status = "reported"
	sim.setReading(d, key, state)
}

// Apply losses before deliveries. Simultaneous crossings keep their source
// order even though sensors are stored in a map.
func (sim *Detectors) updateSensors(now time.Time) bool {
	if len(sim.sensors) == 0 {
		return false
	}
	var ready []sectionKey
	changed := false
	for key, s := range sim.sensors {
		if !s.expires.IsZero() && !now.Before(s.expires) {
			s.due, s.expires = time.Time{}, time.Time{}
			s.Status = "stale"
			sim.setReading(sim.trainPlan, key, "unknown")
			changed = true
		} else if !s.due.IsZero() && !now.Before(s.due) {
			ready = append(ready, key)
		}
	}
	sort.Slice(ready, func(i, j int) bool {
		a, b := sim.sensors[ready[i]], sim.sensors[ready[j]]
		if a.due.Equal(b.due) {
			return a.order < b.order
		}
		return a.due.Before(b.due)
	})
	for _, key := range ready {
		s := sim.sensors[key]
		s.Status = "reported"
		s.due = time.Time{}
		sim.setReading(sim.trainPlan, key, s.Input)
		changed = true
	}
	if changed {
		sim.version++
	}
	return changed
}
