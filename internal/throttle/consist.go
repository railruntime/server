package throttle

import (
	"errors"
	"reflect"
	"time"
)

type Unit struct {
	ID       string `json:"id"`
	Reversed bool   `json:"reversed"`
	Trim     int    `json:"trim"`
	Speed    int    `json:"speed"`
	Target   int    `json:"target"`
	Reverse  bool   `json:"reverse"`
}
type Member struct {
	Unit
	Profile     Profile
	Performance *Performance
}

func (u Unit) project(c State) Unit {
	scale := func(v int) int {
		if v == 0 {
			return 0
		}
		return max(1, (v*(100+u.Trim)+50)/100)
	}
	u.Speed = scale(c.Speed)
	u.Target = scale(c.Target)
	u.Reverse = c.Reverse != u.Reversed
	return u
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
		perf.Maximum = min(perf.Maximum, limit(p.Maximum))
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

func (s *Simulator) attach(c *cab) {
	for _, unit := range c.Units {
		u := s.cabs[unit.ID]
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
		projected := m.project(c.State)
		v.Speed, v.Target, v.Reverse = projected.Speed, projected.Target, projected.Reverse
		v.SpeedGoal = projected.Target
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
