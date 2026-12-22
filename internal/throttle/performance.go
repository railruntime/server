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

func (p Performance) Validate() error {
	if p.Maximum < 1 || p.Maximum > 100 || p.Acceleration < 1 || p.Acceleration > 100 || p.Braking < 1 || p.Braking > 100 {
		return errors.New("Maximum speed, acceleration and braking must each be 1 through 100")
	}
	return nil
}

func (c *cab) aim(target int, now time.Time) {
	if target == c.Target {
		return
	}
	if (c.Target > c.Speed && target > c.Speed) || (c.Target < c.Speed && target < c.Speed) {
		c.Target = target
		return
	}
	c.Target = target
	if !c.Performance.Momentum {
		c.Speed = target
	}
	c.startSpeed = c.Speed
	c.started = now
}

// Derive whole percentage points from elapsed time, independent of poll frequency.
// Motion frames order snapshots without making the driver's next command stale.
func (c *cab) advance(now time.Time) {
	if c.Speed == c.Target || now.Before(c.started) {
		return
	}
	elapsed := now.Sub(c.started)
	previous := c.Speed
	if c.Target > c.startSpeed {
		c.Speed = min(c.Target, c.startSpeed+int(elapsed*time.Duration(c.Performance.Acceleration)/time.Second))
	} else {
		c.Speed = max(c.Target, c.startSpeed-int(elapsed*time.Duration(c.Performance.Braking)/time.Second))
	}
	if previous != c.Speed {
		c.Frame++
	}
}
