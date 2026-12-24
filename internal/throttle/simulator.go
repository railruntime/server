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

type Settings struct {
	Calibration *Calibration
	Members     []Member
	Profile     Profile
	Performance *Performance
}
type Command struct {
	Performance *Performance                     `json:"performance,omitempty"`
	Profile     Profile                          `json:"profile,omitempty"`
	Save        func(Profile, Performance) error `json:"-"`
	Action      string                           `json:"action"`
	Revision    uint64                           `json:"revision"`
	Speed       *int                             `json:"speed,omitempty"`
	Label       string                           `json:"label,omitempty"`
}
type State struct {
	SpeedGoal   int                `json:"speedGoal"`
	Pending     bool               `json:"pending,omitempty"`
	Requested   bool               `json:"requested,omitempty"`
	Requester   string             `json:"requester,omitempty"`
	Outcome     string             `json:"outcome,omitempty"`
	Units       []Unit             `json:"units,omitempty"`
	Blocked     string             `json:"blocked,omitempty"`
	Performance Performance        `json:"performance"`
	Target      int                `json:"target"`
	Frame       uint64             `json:"frame"`
	Profile     Profile            `json:"profile"`
	Active      [len(actions)]bool `json:"active"`
	Revision    uint64             `json:"revision"`
	Owner       string             `json:"owner"`
	Mine        bool               `json:"mine"`
	Connected   bool               `json:"connected"`
	Emergency   bool               `json:"emergency"`
	Speed       int                `json:"speed"`
	Reverse     bool               `json:"reverse"`
	Light       bool               `json:"light"`
	Bell        bool               `json:"bell"`
	Whistle     bool               `json:"whistle"`
	Aux         bool               `json:"aux"`
	Label       string             `json:"label"`
}
type cab struct {
	id              string
	record          Recorder
	calibration     *Calibration
	handoffRevision uint64
	pending         *handoff
	lastCandidate   Controller
	lastResult      string
	parent          *cab
	children        []*cab
	started         time.Time
	startSpeed      int
	State
	driver   Controller
	deadline time.Time
	until    [len(actions)]time.Time
	saving   bool
}
type Simulator struct {
	Record Recorder
	mu     sync.Mutex
	cabs   map[string]*cab
}

func (c *cab) stop() {
	c.Speed, c.Target, c.SpeedGoal = 0, 0, 0
	for _, u := range c.children {
		u.stop()
	}
	clear(c.Active[:])
	clear(c.until[:])
}
func (c *cab) release() {
	c.finishRequest("ended")
	c.detach()
	c.stop()
	c.driver = Controller{}
	c.Owner = ""
}
func (c *cab) expire(now time.Time) {
	if c.Owner != "" && (!now.Before(c.deadline) || !c.driver.active(now)) {
		c.event(c.Owner, "expired")
		c.release()
		c.Revision++
	}
	c.expireRequest(now)
	c.advance(now)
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
		if c.parent != nil {
			continue
		}
		before, frame := c.Revision, c.Frame
		c.expire(now)
		changed = changed || before != c.Revision || frame != c.Frame
	}
	return changed
}

var unavailable = errors.New("Select an in-service locomotive")
var denied = errors.New("Control unavailable. Check the link and current operator")

// Apply linearizes commands and lease expiry. A nil command reads a snapshot.
// Emergency stops can reach existing cabs even during a database outage.
func (s *Simulator) Apply(id string, actor Controller, cmd *Command, eligible bool, initial Settings) (State, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	c := s.cabs[id]
	if c == nil {
		if !eligible {
			return State{}, false, unavailable
		}
		c = s.initCab(id, initial)
	}
	if c.parent != nil {
		parent := c.parent
		before, frame := parent.Revision, parent.Frame
		parent.expire(now)
		if !eligible && (cmd == nil || cmd.Action != "emergency") {
			parent.release()
			parent.Revision++
			return State{}, true, unavailable
		}
		if c.parent != nil {
			if cmd != nil {
				if cmd.Action != "emergency" {
					return State{}, false, groupBusy
				}
				parent.finishRequest("ended")
				parent.stop()
				parent.Emergency = true
				parent.event(actor.User, "emergency")
				parent.Revision++
			}
			return snapshot(parent.memberView(c, id)), parent.Revision != before || parent.Frame != frame, nil
		}
	}
	before, frame := c.Revision, c.Frame
	c.expire(now)
	if eligible && len(initial.Members) > 0 {
		if c.Owner != "" {
			same := len(c.Units) == len(initial.Members)
			for i, m := range initial.Members {
				if !same || m.Unit != c.Units[i] {
					same = false
					break
				}
			}
			if !same {
				c.release()
				c.Revision++
			}
		}
		if c.Owner == "" {
			s.prepare(c, initial.Members, now)
		}
	}
	var err error
	switch {
	case cmd != nil && cmd.Action == "emergency":
		c.finishRequest("ended")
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
		if err == nil && cmd.Action == "take" {
			// Freeze calibration for the lease, including any handoff.
			c.calibration = initial.Calibration
			s.attach(c, initial.Members)
		}

	}
	if err == nil && cmd != nil {
		c.event(actor.User, cmd.Action)
	}
	state := c.State
	state.Units = make([]Unit, len(c.Units))
	for i := range c.Units {
		state.Units[i] = c.unitReading(i)
	}
	state.Mine = c.Owner != "" && actor == c.driver
	c.describeRequest(&state, actor)
	return snapshot(state), c.Revision != before || c.Frame != frame, err
}
func snapshot(state State) State {

	state.Profile = append(Profile(nil), state.Profile...)
	state.Light, state.Bell, state.Whistle, state.Aux = state.Active[0], state.Active[1], state.Active[2], state.Active[3]
	state.Label = state.Profile[3].Label
	return state
}
func (s *Simulator) execute(c *cab, actor Controller, cmd Command, now time.Time) error {
	if !actor.active(now) || actor.Tab == "" || actor.User == "" {
		return denied
	}
	mine := actor == c.driver
	if cmd.Action == "wait" {
		// A late presence update can read the decision but never renews a driver lease.
		if c.pending != nil && c.pending.candidate == actor {
			c.pending.seenUntil = now.Add(lease)
		}
		return nil
	}
	if cmd.Action == "heartbeat" {
		if !mine {
			return denied
		}
		c.deadline = now.Add(lease)
		return nil
	}
	// Speed and function changes don't change who receives a request.
	// Never carry a request or cancellation across another handoff decision.
	sameRequest := (cmd.Action == "request" || cmd.Action == "cancel") && cmd.Revision >= c.handoffRevision && cmd.Revision <= c.Revision
	if cmd.Revision != c.Revision && !sameRequest && !(mine && cmd.Action == "stop") {
		return errors.New("Throttle changed. Review the current controls")
	}
	if c.saving && cmd.Action != "stop" && cmd.Action != "disconnect" && cmd.Action != "release" {
		return errors.New("Profile save in progress")
	}
	switch cmd.Action {
	case "request", "cancel", "approve", "decline":
		return c.handoff(actor, cmd.Action, now)
	case "take":
		if c.Blocked != "" {
			return errors.New(c.Blocked)
		}
		if !c.Connected || c.Owner != "" {
			return denied
		}
		c.lastCandidate = Controller{}
		c.lastResult = ""
		c.handoffRevision = c.Revision + 1
		c.driver = actor
		c.Owner = actor.User
		c.deadline = now.Add(lease)
	case "connect":
		if c.Connected {
			return denied
		}
		c.Connected = true
	default:
		if !mine {
			return denied
		}
		if (c.Speed != 0 || c.Target != 0) && (cmd.Action == "reverse" || cmd.Action == "forward" || cmd.Action == "configure" || cmd.Action == "release") {
			return errors.New("Stop first")
		}
		switch cmd.Action {
		case "disconnect":
			c.release()
			c.Connected = false
		case "release":
			c.release()
		case "reset":
			c.handoffRevision = c.Revision + 1
			c.Emergency = false
		case "stop":
			c.aim(0, now)
		default:
			if c.Emergency {
				return errors.New("Reset emergency stop first")
			}
			switch cmd.Action {
			case "speed":
				if cmd.Speed == nil || *cmd.Speed < 0 || *cmd.Speed > c.Performance.Maximum {
					return errors.New("Choose a speed within the locomotive limit")
				}
				c.aim(*cmd.Speed, now)
			case "forward", "reverse":
				c.Reverse = cmd.Action == "reverse"
			case "configure":
				if len(c.Units) > 0 {
					return errors.New("Configure locomotives individually")
				}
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
