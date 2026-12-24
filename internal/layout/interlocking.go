package layout

import "strings"

type RouteStatus struct {
	CanRelease bool             `json:"canRelease"`
	Progress   *ReleaseProgress `json:"progress,omitempty"`
	Locked     bool             `json:"locked"`
	Reason     string           `json:"reason,omitempty"`
}

// Derive both the command guards and the dispatcher display from one snapshot.
func (sim *Detectors) interlocking(d Drawing, settings map[string]map[string]string, blocks []BlockReading) (map[string]RouteStatus, map[string]string) {
	track := map[int]string{}
	groups, protected, switches := map[string]string{}, map[string]string{}, map[string]string{}
	for _, r := range d.Routes {
		if !sim.locked[r.Name] {
			continue
		}
		if r.Group != "" {
			groups[strings.ToLower(r.Group)] = r.Name
		}
		for name := range settings[r.Name] {
			switches[name] = r.Name
		}
		for _, port := range r.Entries {
			i := port / 2
			track[i] = r.Name
			if b := d.Segments[i].Block; b != "" {
				protected[b] = r.Name
			}
		}
	}
	states := map[string]string{}
	for _, b := range blocks {
		states[b.Name] = b.State
	}
	out := map[string]RouteStatus{}
	for _, r := range d.Routes {
		status := RouteStatus{Locked: sim.locked[r.Name]}
		if p, ok := sim.progress[r.Name]; ok {
			status.Progress = &p
		}
		conflict := groups[strings.ToLower(r.Group)]
		for name := range settings[r.Name] {
			if owner := switches[name]; owner != "" {
				conflict = owner
				break
			}
		}
		for _, port := range r.Entries {
			i := port / 2
			b := d.Segments[i].Block
			if owner := track[i]; owner != "" {
				conflict = owner
			}
			if owner := protected[b]; owner != "" {
				conflict = owner
			}
			if status.Reason != "" {
				continue
			}
			if b == "" {
				if !r.AllowUnassigned {
					status.Reason = "Track without a block. Assign coverage or allow unassigned track."
				}
			} else if states[b] != "clear" {
				status.Reason = "Block " + b + " is " + states[b] + "."
			}
		}
		if !status.Locked && conflict != "" {
			status.Reason = "Conflicts with locked route " + conflict + "."
		}
		alignment, known := sim.alignment(settings[r.Name], status.Locked)
		status.CanRelease = status.Locked && known && status.Reason == "" && sim.trains[r.Name] == nil
		if status.Reason == "" {
			status.Reason = alignment
		}
		if hub := sim.interrupted[r.Name]; status.Locked && hub != "" && status.Reason == "" {
			status.Reason = hub + " lost contact. Release and lock again after checking feedback."
		}
		out[r.Name] = status
	}
	return out, switches
}
