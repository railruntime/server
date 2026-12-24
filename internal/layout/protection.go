// SPDX-License-Identifier: AGPL-3.0-only
package layout

import "math"

// Signal icons are schematic. The first track in a new block is the
// enforcement boundary, measured along the directed path.
type blockEntry struct {
	at   float64
	name string
}

// Build a private view for this train only. The dispatcher and other trains
// still see the occupied track behind the train's front.
func (sim *Detectors) limits(t *testTrain) map[string]SignalReading {
	d := sim.trainPlan
	blocks := sim.trainBlocks(d.Segments, t.footprint)
	guards, _ := sim.interlocking(d, sim.routeSettings, blocks)
	snapshot := Detection{Blocks: blocks, Interlocking: guards, Feedback: sim.feedback, Positions: sim.positions}
	signals := snapshot.signalReadings(d.Signals)
	limits := make(map[string]SignalReading)
	for _, b := range blocks {
		if b.State != "clear" {
			limits[b.Name] = SignalReading{"Stop", b.Name + " is " + b.State + "."}
		}
	}
	for _, s := range d.Signals {
		if s.Route != "" && s.Route != t.Route {
			continue
		}
		v := signals[s.Name]
		prior := limits[s.Block]
		if prior.Aspect == "Stop" || v.Aspect == "Clear" || prior.Aspect == v.Aspect {
			continue
		}
		v.Reason = s.Name + " · " + v.Reason
		limits[s.Block] = v
	}
	return limits
}

// Apply speed limits immediately. Never step over an unchecked block,
// including when a timer tick is late. Recheck at the next tick after entry.
func (sim *Detectors) protectedStep(t *testTrain, elapsed float64) float64 {
	t.Speed = t.maximum
	t.Restriction = ""
	hold := func(reason string) float64 {
		t.Speed = 0
		t.Restriction = "Held · " + reason
		return 0
	}
	if !sim.locked[t.Route] || sim.interrupted[t.Route] != "" {
		return hold("Route interrupted. Remove train and inspect the lock.")
	}
	if reason, _ := sim.alignment(sim.routeSettings[t.Route], true); reason != "" {
		return hold(reason)
	}
	limits := sim.limits(t)
	current := limits[t.entries[0].name]
	if current.Aspect == "Stop" {
		return hold(current.Reason)
	}
	if current.Aspect == "Approach" {
		t.Speed = t.ApproachSpeed
		t.Restriction = "Approach · " + current.Reason
	}
	if len(t.entries) == 1 {
		return elapsed * t.Speed
	}
	next := t.entries[1]
	gap := next.at - t.Distance
	ahead := limits[next.name]
	if ahead.Aspect == "Stop" {
		// Stop a quarter inch short, or immediately on very short track.
		if gap <= 0.25+1e-9 {
			return hold(ahead.Reason)
		}
		t.Speed = t.ApproachSpeed
		t.Restriction = "Approach · " + ahead.Reason
		if elapsed*t.Speed >= gap-0.25 {
			hold(ahead.Reason)
			return gap - 0.25
		}
		return elapsed * t.Speed
	}
	return math.Min(elapsed*t.Speed, gap)
}
