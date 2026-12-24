package throttle

// Reading is the public subset of a cab. No controller keys, credentials,
// function profiles or command revisions are part of the monitor feed.
type Reading struct {
	Functions []string `json:"functions"`
	Owner     string   `json:"owner"`
	Connected bool     `json:"connected"`
	Emergency bool     `json:"emergency"`
	Speed     int      `json:"speed"`
	Target    int      `json:"target"`
	Reverse   bool     `json:"reverse"`
	Units     []Unit   `json:"units,omitempty"`
}

// Live copies one simulator frame. RunThrottle advances the simulation and
// expires leases independently of observers. A consist owns its member rows.
func (s *Simulator) Live() map[string]Reading {
	s.mu.Lock()
	defer s.mu.Unlock()
	result := make(map[string]Reading)
	for id, c := range s.cabs {
		if c.parent != nil {
			continue
		}
		group := len(c.Units) > 0
		if group && c.Owner == "" && c.Connected && !c.Emergency {
			continue
		}
		reading := Reading{Owner: c.Owner, Connected: c.Connected, Emergency: c.Emergency, Speed: c.Speed, Target: c.Target, Reverse: c.Reverse}
		reading.Functions = []string{}
		for i, fn := range c.Profile {
			if c.Active[i] {
				reading.Functions = append(reading.Functions, fn.Label)
			}
		}
		if c.Owner != "" {
			for _, unit := range c.Units {
				reading.Units = append(reading.Units, unit.project(c.State))
			}
		}
		result[id] = reading
	}
	return result
}
