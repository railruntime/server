package throttle

import (
	"errors"
	"time"
)

const lease = 6 * time.Second

// A request belongs to the authenticated session and browser tab that made it.
// Only the current driver can commit a transfer, under the simulator mutex.
type handoff struct {
	candidate          Controller
	expires, seenUntil time.Time
}

func (c *cab) finishRequest(result string) {
	if c.pending == nil {
		return
	}
	c.lastCandidate = c.pending.candidate
	c.lastResult = result
	c.pending = nil
	c.handoffRevision = c.Revision + 1
}

func (c *cab) expireRequest(now time.Time) {
	p := c.pending
	if p == nil {
		return
	}
	if !now.Before(p.expires) || !now.Before(p.seenUntil) || !p.candidate.active(now) {
		c.finishRequest("expired")
		c.Revision++
	}
}

func (c *cab) describeRequest(state *State, actor Controller) {
	if c.pending != nil {
		state.Pending = true
		state.Requested = c.pending.candidate == actor
		if state.Mine {
			state.Requester = c.pending.candidate.User
		}
	}
	if actor == c.lastCandidate && !state.Mine && !state.Requested {
		state.Outcome = c.lastResult
	}
}

func (c *cab) handoff(actor Controller, action string, now time.Time) error {
	switch action {
	case "request":
		if c.Owner == "" || actor == c.driver || !c.Connected || c.Emergency {
			return denied
		}
		if c.pending != nil {
			return errors.New("Another control request is pending")
		}
		c.handoffRevision = c.Revision + 1
		c.pending = &handoff{candidate: actor, expires: now.Add(30 * time.Second), seenUntil: now.Add(lease)}
	case "cancel":
		if c.pending == nil || actor != c.pending.candidate {
			return denied
		}
		c.finishRequest("")
	case "decline", "approve":
		if c.pending == nil || actor != c.driver {
			return denied
		}
		if action == "decline" {
			c.finishRequest("declined")
			break
		}
		if c.Speed != 0 || c.Target != 0 {
			return errors.New("Stop before transferring control")
		}
		if c.Emergency || !c.Connected {
			return denied
		}
		// Keep consist members attached throughout. The incoming driver starts
		// at zero with all outputs off and a fresh lease.
		c.stop()
		c.driver = c.pending.candidate
		c.Owner = c.driver.User
		c.deadline = now.Add(lease)
		c.finishRequest("")
	default:
		return denied
	}
	c.Revision++
	return nil
}
