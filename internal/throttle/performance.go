package throttle

import (
	"errors"
	"time"
)

type Performance struct {
	Maximum      int  `json:"maximum"`
	Acceleration int  `json:"acceleration"`
	Braking      int  `json:"braking"`
	Momentum     bool `json:"momentum"`
}

func DefaultPerformance() Performance {
	return Performance{Maximum: 100, Acceleration: 10, Braking: 20}
}

type PerformancePreset struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Performance Performance `json:"performance"`
}

// Illustrative layout simulator settings, independent of decoder motor control.
func PerformancePresets() []PerformancePreset {
	return []PerformancePreset{
		{"default", "Default", DefaultPerformance()},
		{"steam", "Steam", Performance{Maximum: 75, Acceleration: 5, Braking: 10, Momentum: true}},
		{"switcher", "Diesel switcher", Performance{Maximum: 40, Acceleration: 12, Braking: 24, Momentum: true}},
		{"diesel", "Road diesel", Performance{Maximum: 80, Acceleration: 8, Braking: 16, Momentum: true}},
		{"passenger", "Passenger", Performance{Maximum: 100, Acceleration: 10, Braking: 15, Momentum: true}},
	}
}

func (p Performance) Validate() error {
	if p.Maximum < 1 || p.Maximum > 100 || p.Acceleration < 1 || p.Acceleration > 100 || p.Braking < 1 || p.Braking > 100 {
		return errors.New("Maximum speed, acceleration and braking must each be 1 through 100")
	}
	return nil
}

func (c *cab) aim(target int, now time.Time) {
	if len(c.children) > 0 {
		c.Target = target
		for i, u := range c.children {
			unit := c.Units[i]
			u.Reverse = c.Reverse != unit.Reversed
			demand := (target*10*(100+unit.Trim) + 50) / 100
			goal := u.calibration.target(demand, u.Performance.Maximum, u.Reverse)
			u.aimAt(wholeSpeed(demand), wholeSpeed(goal), now)
		}
		c.groupMotion()
		return
	}
	c.aimAt(target, c.speedGoal(target), now)
}
func (c *cab) aimAt(target, goal int, now time.Time) {
	if target == c.Target && goal == c.SpeedGoal {
		return
	}
	old := c.SpeedGoal
	c.SpeedGoal = goal
	if (old > c.Speed && goal > c.Speed) || (old < c.Speed && goal < c.Speed) {
		c.Target = target
		return
	}
	c.Target = target
	if !c.Performance.Momentum {
		c.Speed = goal
	}
	c.startSpeed = c.Speed
	c.started = now
}

// Derive whole percentage points from elapsed time, independent of poll frequency.
// Motion frames order snapshots without making the driver's next command stale.
func (c *cab) advance(now time.Time) {
	if len(c.children) > 0 {
		for _, u := range c.children {
			before := u.Frame
			u.advance(now)
			if before != u.Frame {
				c.Frame++
			}
		}
		c.groupMotion()
		return
	}
	goal := c.SpeedGoal
	if c.Speed == goal || now.Before(c.started) {
		return
	}
	elapsed := now.Sub(c.started)
	previous := c.Speed
	if goal > c.startSpeed {
		c.Speed = min(goal, c.startSpeed+int(elapsed*time.Duration(c.Performance.Acceleration)/time.Second))
	} else {
		c.Speed = max(goal, c.startSpeed-int(elapsed*time.Duration(c.Performance.Braking)/time.Second))
	}
	if previous != c.Speed {
		c.Frame++
	}
}
