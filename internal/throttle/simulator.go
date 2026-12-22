// Package throttle models virtual locomotives only. It has no device transport.
package throttle

import (
	"errors"

	"sync"
	"time"
)

type Controller struct {
	User, Tab string
	Revoked   <-chan struct{}
	Expiry    time.Time
}

func (c Controller) active(now time.Time) bool {
	select {
	case <-c.Revoked:
		return false
	default:
		return now.Before(c.Expiry)
	}
}

type Command struct {
	Profile  Profile             `json:"profile,omitempty"`
	Save     func(Profile) error `json:"-"`
	Action   string              `json:"action"`
	Revision uint64              `json:"revision"`
	Speed    *int                `json:"speed,omitempty"`
	Label    string              `json:"label,omitempty"`
}
type State struct {
	Profile   Profile            `json:"profile"`
	Active    [len(actions)]bool `json:"active"`
	Revision  uint64             `json:"revision"`
	Owner     string             `json:"owner"`
	Mine      bool               `json:"mine"`
	Connected bool               `json:"connected"`
	Emergency bool               `json:"emergency"`
	Speed     int                `json:"speed"`
	Reverse   bool               `json:"reverse"`
	Light     bool               `json:"light"`
	Bell      bool               `json:"bell"`
	Whistle   bool               `json:"whistle"`
	Aux       bool               `json:"aux"`
	Label     string             `json:"label"`
}
type cab struct {
	State
	driver   Controller
	deadline time.Time
	until    [len(actions)]time.Time
	saving   bool
}
type Simulator struct {
	mu   sync.Mutex
	cabs map[string]*cab
}

func (c *cab) stop() {
	c.Speed = 0
	clear(c.Active[:])
	clear(c.until[:])
}
func (c *cab) release() {
	c.stop()
	c.driver = Controller{}
	c.Owner = ""
}
func (c *cab) expire(now time.Time) {
	if c.Owner != "" && (!now.Before(c.deadline) || !c.driver.active(now)) {
		c.release()
		c.Revision++
	}
	for i, t := range c.until {
		if !t.IsZero() && !now.Before(t) {
			c.Active[i] = false
			c.until[i] = time.Time{}
			c.Revision++
		}
	}
}
func (s *Simulator) Tick() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	changed := false
	now := time.Now()
	for _, c := range s.cabs {
		before := c.Revision
		c.expire(now)
		changed = changed || before != c.Revision
	}
	return changed
}

var unavailable = errors.New("Select an in-service locomotive")
var denied = errors.New("Control unavailable. Check the link and current operator")

// Apply linearizes commands and lease expiry. A nil command reads a snapshot.
// Emergency stops can reach existing cabs even during a database outage.
func (s *Simulator) Apply(id string, actor Controller, cmd *Command, eligible bool, initial Profile) (State, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	c := s.cabs[id]
	if c == nil {
		if !eligible {
			return State{}, false, unavailable
		}
		if s.cabs == nil {
			s.cabs = make(map[string]*cab)
		}
		if initial == nil {
			initial = DefaultProfile()
		}
		c = &cab{State: State{Connected: true, Profile: initial}}
		s.cabs[id] = c
	}
	before := c.Revision
	c.expire(now)
	var err error
	switch {
	case cmd != nil && cmd.Action == "emergency":
		c.stop()
		c.Emergency = true
		c.Revision++
	case !eligible:
		if c.Owner != "" {
			c.release()
			c.Revision++
		}
		err = unavailable
	case cmd != nil:
		err = s.execute(c, actor, *cmd, now)
	}
	state := c.State
	state.Profile = append(Profile(nil), c.Profile...)
	state.Light, state.Bell, state.Whistle, state.Aux = state.Active[0], state.Active[1], state.Active[2], state.Active[3]
	state.Label = state.Profile[3].Label
	state.Mine = c.Owner != "" && actor == c.driver
	return state, c.Revision != before, err
}
func (s *Simulator) execute(c *cab, actor Controller, cmd Command, now time.Time) error {
	if !actor.active(now) || actor.Tab == "" || actor.User == "" {
		return denied
	}
	mine := actor == c.driver
	if cmd.Action == "heartbeat" {
		if !mine {
			return denied
		}
		c.deadline = now.Add(6 * time.Second)
		return nil
	}
	if cmd.Revision != c.Revision && !(mine && cmd.Action == "stop") {
		return errors.New("Throttle changed. Review the current controls")
	}
	if c.saving && cmd.Action != "stop" && cmd.Action != "disconnect" && cmd.Action != "release" {
		return errors.New("Profile save in progress")
	}
	switch cmd.Action {
	case "take":
		if !c.Connected || c.Owner != "" {
			return denied
		}
		c.driver = actor
		c.Owner = actor.User
		c.deadline = now.Add(6 * time.Second)
	case "connect":
		if c.Connected {
			return denied
		}
		c.Connected = true
	default:
		if !mine {
			return denied
		}
		if c.Speed != 0 && (cmd.Action == "reverse" || cmd.Action == "forward" || cmd.Action == "configure" || cmd.Action == "release") {
			return errors.New("Stop first")
		}
		switch cmd.Action {
		case "disconnect":
			c.release()
			c.Connected = false
		case "release":
			c.release()
		case "reset":
			c.Emergency = false
		case "stop":
			c.Speed = 0
		default:
			if c.Emergency {
				return errors.New("Reset emergency stop first")
			}
			switch cmd.Action {
			case "speed":
				if cmd.Speed == nil || *cmd.Speed < 0 || *cmd.Speed > 100 {
					return errors.New("Choose a speed from 0 to 100")
				}
				c.Speed = *cmd.Speed
			case "forward", "reverse":
				c.Reverse = cmd.Action == "reverse"
			case "configure":
				return s.configure(c, cmd)
			default:
				if err := c.trigger(cmd.Action, now); err != nil {
					return err
				}
			}
		}
	}
	c.Revision++
	return nil
}
