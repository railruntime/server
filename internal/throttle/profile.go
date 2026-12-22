package throttle

import (
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Function struct {
	Output  int    `json:"output,omitempty"` // Zero preserves the original slot assignment.
	Label   string `json:"label"`
	Enabled bool   `json:"enabled"`
	Pulse   bool   `json:"pulse"`
	PulseMs int    `json:"pulseMs,omitempty"`
}
type Profile []Function

var actions = [...]string{"light", "bell", "whistle", "aux", "smoke", "sound", "accessory1", "accessory2"}

func DefaultProfile() Profile {
	return Profile{
		{0, "Headlight", true, false, 0}, {0, "Bell", true, false, 0}, {0, "Whistle", true, true, 1000}, {0, "Cab light", true, false, 0},
		{0, "Smoke", false, false, 0}, {0, "Engine sound", false, false, 0}, {0, "Accessory 1", false, false, 0}, {0, "Accessory 2", false, false, 0},
	}
}
func (f Function) Channel(slot int) int {
	if f.Output == 0 {
		return slot + 1
	}
	return f.Output
}

func (p Profile) Validate() error {
	if len(p) != len(actions) {
		return errors.New("Expected eight function slots")
	}
	var used [9]bool
	for i, f := range p {
		channel := f.Channel(i)
		if channel < 1 || channel > 8 {
			return errors.New("Choose an output from 1 to 8")
		}
		if f.Enabled {
			if used[channel] {
				return errors.New("Give each enabled function a different output")
			}
			used[channel] = true
		}
		if f.PulseMs != 0 && (f.PulseMs < 100 || f.PulseMs > 5000) {
			return errors.New("Pulse duration must be 100–5000 milliseconds")
		}
		if f.Pulse && f.PulseMs == 0 {
			p[i].PulseMs = 1000
		}
		name := strings.TrimSpace(f.Label)
		if name == "" || utf8.RuneCountInString(name) > 24 || strings.IndexFunc(name, unicode.IsControl) >= 0 {
			return errors.New("Function names need 1 to 24 printable characters")
		}
		for _, other := range p[:i] {
			if other.Enabled && f.Enabled && strings.EqualFold(name, other.Label) {
				return errors.New("Give each enabled function a different name")
			}
		}
		p[i].Label = name
	}
	return nil
}

func (c *cab) trigger(action string, now time.Time) error {
	for i, key := range actions {
		if action != key {
			continue
		}
		f := c.Profile[i]
		if !f.Enabled {
			return errors.New("Function disabled")
		}
		if f.Pulse {
			c.Active[i] = true
			ms := f.PulseMs
			if ms == 0 {
				ms = 1000
			}
			c.until[i] = now.Add(time.Duration(ms) * time.Millisecond)
		} else {
			c.Active[i] = !c.Active[i]
		}
		return nil
	}
	return errors.New("Unknown throttle action")
}

// Keep database latency out of the simulator mutex. Emergency stops and
// expiry still run while the stopped driver saves a profile.
func (s *Simulator) configure(c *cab, cmd Command) error {
	p := append(Profile(nil), cmd.Profile...)
	if p == nil && cmd.Label != "" {
		p = append(Profile(nil), c.Profile...)
		p[3].Label = cmd.Label
	}
	perf := c.Performance
	if cmd.Performance != nil {
		if p == nil {
			p = append(Profile(nil), c.Profile...)
		}
		perf = *cmd.Performance
		if err := perf.Validate(); err != nil {
			return err
		}
	}
	if err := p.Validate(); err != nil {
		return err
	}
	if cmd.Save == nil {
		return errors.New("Profile storage unavailable")
	}
	c.saving = true
	s.mu.Unlock()
	err := cmd.Save(p, perf)
	s.mu.Lock()
	c.saving = false
	c.expire(time.Now())
	if err != nil {
		return err
	}
	c.stop()
	c.Performance = perf
	c.Profile = p
	c.Revision++
	return nil
}

// SaveIdleProfile shares profile storage with the decoder editor without taking
// a layout lease. An active layout cab retains exclusive editing rights.
func (s *Simulator) SaveIdleProfile(id string, initial Settings, profile Profile, save func(Profile, Performance) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.cabs[id]
	if c == nil {
		c = s.initCab(id, initial)
	}
	c.expire(time.Now())
	if c.parent != nil || c.Owner != "" || c.saving || c.Emergency || c.Speed != 0 || c.Target != 0 {
		return errors.New("Release the layout throttle and clear any emergency before editing here.")
	}
	return s.configure(c, Command{Profile: profile, Save: save})
}
