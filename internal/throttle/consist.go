package throttle

import (
	"errors"
	"reflect"
	"time"
)

type Unit struct {
	ID        string `json:"id"`
	Reversed  bool   `json:"reversed"`
	Trim      int    `json:"trim"`
	SpeedGoal int    `json:"speedGoal"`
	Speed     int    `json:"speed"`
	Target    int    `json:"target"`
	Reverse   bool   `json:"reverse"`
}
type Member struct {
	Unit
	Profile     Profile
	Calibration *Calibration
	Performance *Performance
}

func (c *cab) unitReading(i int) Unit {
	u := c.Units[i]
	u.Reverse = c.Reverse != u.Reversed
	if i < len(c.children) {
		child := c.children[i]
		u.Target, u.Speed, u.SpeedGoal = child.Target, child.Speed, child.SpeedGoal
	}
	return u
}

// Routes need one representative speed. Preserve nonzero motion until the
// last unit stops so a rounded average cannot permit an early reversal.
func (c *cab) groupMotion() {
	speed, goal := 0, 0
	for _, u := range c.children {
		speed += u.Speed
		goal += u.SpeedGoal
	}
	mean := func(sum int) int {
		if sum == 0 {
			return 0
		}
		return max(1, (sum+len(c.children)/2)/len(c.children))
	}
	c.Speed, c.SpeedGoal = mean(speed), mean(goal)
}

func (s *Simulator) initCab(id string, initial Settings) *cab {
	if s.cabs == nil {
		s.cabs = make(map[string]*cab)
	}
	if initial.Profile == nil {
		initial.Profile = DefaultProfile()
	}
	perf := DefaultPerformance()
	if initial.Performance != nil {
		perf = *initial.Performance
	}
	c := &cab{id: id, record: s.Record, State: State{Connected: true, Profile: initial.Profile, Performance: perf}}
	s.cabs[id] = c
	return c
}

// All units are checked and claimed under the same simulator mutex.
func (s *Simulator) prepare(c *cab, members []Member, now time.Time) {
	units := make([]Unit, len(members))
	perf := Performance{Maximum: 100, Acceleration: 100, Braking: 100}
	blocked := ""
	var lead Profile
	for i, m := range members {
		u := s.cabs[m.ID]
		if u == nil {
			u = s.initCab(m.ID, Settings{Profile: m.Profile, Performance: m.Performance})
		}
		if u.parent != nil {
			u.parent.expire(now)
		} else {
			u.expire(now)
		}
		if u.parent != nil || u.Owner != "" || u.saving {
			blocked = "Release individual or group control first."
		}
		if !u.Connected || u.Emergency {
			blocked = "Reconnect and reset each locomotive first."
		}
		if i == 0 {
			lead = u.Profile
		}
		units[i] = m.Unit
		p := u.Performance
		// Round each projected output to the nearest point without exceeding a unit limit.
		limit := func(rate int) int { return max(1, ((rate+1)*100-51)/(100+m.Trim)) }
		cap := ((p.Maximum*10+1)*100 - 51) / (10 * (100 + m.Trim))
		if cap == 0 {
			blocked = "Reduce trim or raise the unit limit before driving."
		}
		perf.Maximum = min(perf.Maximum, max(1, cap))
		if p.Momentum {
			perf.Momentum = true
			perf.Acceleration = min(perf.Acceleration, limit(p.Acceleration))
			perf.Braking = min(perf.Braking, limit(p.Braking))
		}
	}
	if !perf.Momentum {
		perf.Acceleration = 10
		perf.Braking = 20
	}
	if !reflect.DeepEqual(c.Units, units) || !reflect.DeepEqual(c.Profile, lead) || c.Performance != perf || c.Blocked != blocked {
		c.Units = units
		c.Profile = lead
		c.Performance = perf
		c.Blocked = blocked
		c.Revision++
	}
}

func (s *Simulator) attach(c *cab, members []Member) {
	for i, unit := range c.Units {
		u := s.cabs[unit.ID]
		u.calibration = members[i].Calibration
		u.parent = c
		c.children = append(c.children, u)
		u.Revision++
		u.Frame = 0
	}
}

func (c *cab) detach() {
	for i, u := range c.children {
		u.parent = nil
		u.stop()
		u.Reverse = c.Units[i].Reversed != c.Reverse
		u.Emergency = c.Emergency
		u.Revision += c.Revision + 1
	}
	c.children = nil
}

func (c *cab) memberView(u *cab, id string) State {
	v := u.State
	for i, m := range c.Units {
		if m.ID != id {
			continue
		}
		projected := c.unitReading(i)
		v.Speed, v.Target, v.Reverse = projected.Speed, projected.Target, projected.Reverse
		v.SpeedGoal = projected.SpeedGoal
		v.Owner = c.Owner
		v.Emergency = c.Emergency
		v.Revision += c.Revision
		v.Frame = c.Frame
		v.Blocked = "Controlled through a consist."
		if i == 0 {
			v.Active = c.Active
		}
		break
	}
	return v
}

var groupBusy = errors.New("Release the consist before controlling a member")

// InvalidateConsist ends a lease after an edit or disband. Retain the revision
// so a delayed command cannot drive a newly composed group.
func (s *Simulator) InvalidateConsist(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.cabs["consist:"+id]; c != nil {
		if c.Owner != "" {
			c.event(c.Owner, "invalidated")
		}
		c.release()
		c.Revision++
	}
}
