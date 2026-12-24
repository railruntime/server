package layout

// ReleaseProgress belongs to one lock cycle. A fault disables automatic
// release for that cycle without preventing a guarded manual release.
type ReleaseProgress struct {
	Entered  int    `json:"entered"`
	Cleared  int    `json:"cleared"`
	Total    int    `json:"total"`
	Fault    string `json:"fault,omitempty"`
	Released bool   `json:"released"`
}

// Validate after entry ports have been checked. Adjacent segments can
// represent the same detector, but returning to it would be ambiguous.
func (r Route) sequence(segments []Segment) ([]sectionKey, error) {
	if r.ReleaseMode == "" {
		return nil, nil
	}
	if r.AllowUnassigned || (r.ReleaseMode != "sequence" && r.ReleaseMode != "overlap") {
		return nil, Invalid("Check release mode and require full coverage for route " + r.Name + ".")
	}
	var keys []sectionKey
	seen := map[sectionKey]bool{}
	for _, port := range r.Entries {
		s := segments[port/2]
		key := sectionKey{s.Block, s.Section}
		if len(keys) > 0 && keys[len(keys)-1] == key {
			continue
		}
		if s.Block == "" || s.Section == "" || seen[key] {
			return nil, Invalid("Route " + r.Name + " needs continuous coverage without returning to a detector.")
		}
		seen[key] = true
		keys = append(keys, key)
	}
	if len(keys) < 2 {
		return nil, Invalid("Automatic release needs at least two sections on route " + r.Name + ".")
	}
	return keys, nil
}

// Called only for changed, accepted detector readings while holding sim.mu.
func (sim *Detectors) advance(d Drawing, key sectionKey, state string, blocks []BlockReading) {
	for _, r := range d.Routes {
		p, ok := sim.progress[r.Name]
		if !ok || !sim.locked[r.Name] || p.Fault != "" {
			continue
		}
		keys, _ := r.sequence(d.Segments) // checked by routeSettings before each command
		relevant := false
		for _, k := range keys {
			if k.block == key.block {
				relevant = true
				break
			}
		}
		if !relevant {
			continue
		}
		alignment, _ := sim.alignment(sim.routeSettings[r.Name], true)
		switch {
		case alignment != "":
			p.Fault = alignment
		case state == "unknown":
			p.Fault = "Detector reading lost."
		case state == "occupied":
			if p.Entered >= len(keys) || keys[p.Entered] != key {
				p.Fault = "Unexpected section occupied."
			} else {
				p.Entered++
			}
		case p.Cleared >= p.Entered || keys[p.Cleared] != key:
			p.Fault = "Sections cleared out of order."
		case r.ReleaseMode == "overlap" && p.Entered < len(keys) && p.Entered == p.Cleared+1:
			p.Fault = "Required overlap missing."
		default:
			p.Cleared++
			if p.Cleared == p.Total {
				clear := map[string]bool{}
				for _, b := range blocks {
					clear[b.Name] = b.State == "clear"
				}
				for _, k := range keys {
					if !clear[k.block] {
						p.Fault = "Route blocks are not clear."
						break
					}
				}
				if train := sim.trains[r.Name]; train != nil && train.cursor < len(train.events) {
					p.Fault = "A train is still on the route."
				}
				if p.Fault == "" {
					delete(sim.locked, r.Name)
					p.Released = true
				}
			}
		}
		sim.progress[r.Name] = p
	}
}
