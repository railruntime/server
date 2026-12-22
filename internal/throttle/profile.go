package throttle

import (
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Function struct {
	Label   string `json:"label"`
	Enabled bool   `json:"enabled"`
	Pulse   bool   `json:"pulse"`
}
type Profile []Function

var actions = [...]string{"light", "bell", "whistle", "aux", "smoke", "sound", "accessory1", "accessory2"}

func DefaultProfile() Profile {
	return Profile{
		{"Headlight", true, false}, {"Bell", true, false}, {"Whistle", true, true}, {"Cab light", true, false},
		{"Smoke", false, false}, {"Engine sound", false, false}, {"Accessory 1", false, false}, {"Accessory 2", false, false},
	}
}
func (p Profile) Validate() error {
	if len(p) != len(actions) {
		return errors.New("Expected eight function slots")
	}
	for i, f := range p {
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
			c.until[i] = now.Add(time.Second)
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
