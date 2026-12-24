// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"slices"
	"time"
)

// The local process gets a one-use enrollment secret, then a distinct
// session secret. Neither belongs in hub views, wiring or replay history.
type peerLink struct {
	secret   string
	expires  time.Time
	sequence uint64
	request  uint64
}

type PeerSample struct {
	Number int    `json:"number"`
	Value  string `json:"value"`
	Ack    uint64 `json:"ack,omitempty"`
}
type PeerInput struct {
	Sequence uint64       `json:"sequence"`
	Samples  []PeerSample `json:"samples"`
}
type PeerChannel struct {
	Number   int       `json:"number"`
	Target   HubTarget `json:"target"`
	Request  uint64    `json:"request,omitempty"`
	Position string    `json:"position,omitempty"`
}
type PeerReply struct {
	Secret   string        `json:"secret,omitempty"`
	Sequence uint64        `json:"sequence"`
	Channels []PeerChannel `json:"channels"`
}

var ErrPeer = errors.New("hub session unavailable")

func (sim *Detectors) external(target HubTarget) bool {
	c := sim.bindings[target]
	return c != nil && c.hub.Status == "external"
}

// Called under the detector lock. Issuance requires a deliberate disconnect
// so that pending throws and simulated detector events have been invalidated.
func (sim *Detectors) pair(h *virtualHub, now time.Time) error {
	if h.connected() || len(h.channels) == 0 {
		return Conflict("Assign channels and disconnect the hub first.")
	}
	for _, c := range h.channels {
		if t := c.Target; t.Turnout != "" && sim.feedback[t.Turnout].Fault != "none" || t.Block != "" && sim.sensors[sectionKey{t.Block, t.Section}] != nil {
			return Conflict("Reset local channel faults and detector timing before pairing.")
		}
		if c.Review != "" {
			return Conflict("Resolve wiring reviews before pairing.")
		}
	}
	h.Status = "pairing"
	h.peer = peerLink{secret: rand.Text(), expires: now.Add(2 * time.Minute)}
	return nil
}

func (sim *Detectors) Exchange(id, secret string, in PeerInput) (PeerReply, bool, error) {
	sim.mu.Lock()
	defer sim.mu.Unlock()
	return sim.exchange(id, secret, in, time.Now())
}

func (sim *Detectors) exchange(id, secret string, in PeerInput, now time.Time) (PeerReply, bool, error) {
	var out PeerReply
	h := sim.hubs[id]
	if sim.readings == nil || h == nil || secret == "" || subtle.ConstantTimeCompare([]byte(secret), []byte(h.peer.secret)) != 1 {
		return out, false, ErrPeer
	}
	if sim.expirePeer(h, now) {
		sim.version++
		return out, true, ErrPeer
	}
	changed := false
	switch h.Status {
	case "pairing":
		if in.Sequence != 0 || len(in.Samples) != 0 {
			return out, false, Invalid("Expected enrollment.")
		}
		h.peer = peerLink{secret: rand.Text()}
		out.Secret = h.peer.secret
		h.Status = "external"
		h.Session++
		h.Heartbeats = 0
		for _, c := range h.channels {
			c.Sequence = 0
			c.request = 0
		}
		changed = true
	case "external":
		if in.Sequence != h.peer.sequence {
			return out, false, Conflict("Unexpected report sequence.")
		}
		if len(in.Samples) != len(h.channels) {
			return out, false, Invalid("Expected a complete snapshot.")
		}
		// Validate the whole snapshot before touching any indications.
		seen := map[int]bool{}
		for _, s := range in.Samples {
			c := h.channels[s.Number]
			if c == nil || seen[s.Number] {
				return out, false, Invalid("Unknown or duplicate channel.")
			}
			seen[s.Number] = true
			if c.Target.Turnout != "" {
				if s.Value != "normal" && s.Value != "reverse" && s.Value != "unknown" {
					return out, false, Invalid("Invalid points.")
				}
				if s.Ack != c.sent {
					return out, false, Conflict("Wrong request acknowledgement.")
				}
			} else if s.Ack != 0 || (s.Value != "clear" && s.Value != "occupied" && s.Value != "unknown") {
				return out, false, Invalid("Invalid occupancy.")
			}
		}
		// Apply turnout feedback before occupancy so a lost indication
		// cannot silently permit automatic release in the same snapshot.
		for _, s := range in.Samples {
			c := h.channels[s.Number]
			if name := c.Target.Turnout; name != "" {
				if c.request != s.Ack {
					continue
				} // a newer throw awaits the next poll
				f := sim.feedback[name]
				if !f.Acknowledged && c.request != 0 {
					f.Acknowledged = true
					sim.feedback[name] = f
					changed = true
					continue // acknowledgement alone never establishes position
				}
				if !c.accept(hubFrame{h.Session, in.Sequence, now, s.Value}, now) {
					continue
				}
				old := sim.positions[name]
				if s.Value != "unknown" {
					f.last = s.Value
					f.Moving = false
					f.Acknowledged = false
					c.request = 0
					c.deadline = time.Time{}
				}
				sim.feedback[name] = f
				sim.positions[name] = s.Value
				if old != s.Value {
					changed = true
					if old != "unknown" {
						sim.interruptTarget(c.Target, h.Name)
					}
				}
			}
		}
		// Reports in one snapshot have no relative event order. Never use
		// channel order to infer a sequence of crossings for automatic release.
		sim.guardSnapshot(h, in.Samples)
		for _, s := range in.Samples {
			c := h.channels[s.Number]
			if c.Target.Turnout != "" {
				continue
			}
			if !c.accept(hubFrame{h.Session, in.Sequence, now, s.Value}, now) {
				continue
			}
			k := sectionKey{c.Target.Block, c.Target.Section}
			if sim.readings[k] != s.Value {
				sim.setReading(sim.trainPlan, k, s.Value)
				changed = true
			}
		}
	default:
		return out, false, ErrPeer
	}
	h.lastBeat = now
	h.Heartbeats++
	h.peer.sequence++
	out.Sequence = h.peer.sequence
	for _, c := range h.channels {
		ch := PeerChannel{Number: c.Number, Target: c.Target, Request: c.request}
		if c.request != 0 {
			ch.Position = sim.feedback[c.Target.Turnout].Requested
		}
		c.sent = c.request
		out.Channels = append(out.Channels, ch)
	}
	slices.SortFunc(out.Channels, func(a, b PeerChannel) int { return a.Number - b.Number })
	if changed {
		sim.version++
	}
	return out, changed, nil
}

func (sim *Detectors) expirePeer(h *virtualHub, now time.Time) bool {
	if h.Status == "pairing" && !now.Before(h.peer.expires) {
		h.Status = "offline"
		h.peer = peerLink{}
		return true
	}
	if h.Status != "external" {
		return false
	}
	expired := now.Sub(h.lastBeat) >= heartbeatTimeout
	for _, c := range h.channels {
		if !c.deadline.IsZero() && !now.Before(c.deadline) {
			expired = true
		}
	}
	if expired {
		sim.loseHub(h, "timeout", now)
	}
	return expired
}

func (sim *Detectors) guardSnapshot(h *virtualHub, samples []PeerSample) {
	if len(sim.progress) == 0 {
		return
	}
	changes := map[string]int{}
	for _, s := range samples {
		target := h.channels[s.Number].Target
		if target.Block != "" && sim.readings[sectionKey{target.Block, target.Section}] != s.Value {
			changes[target.Block]++
		}
	}
	for _, r := range sim.trainPlan.Routes {
		p, ok := sim.progress[r.Name]
		if !ok || !sim.locked[r.Name] || p.Fault != "" {
			continue
		}
		n := 0
		for block, count := range changes {
			if sim.usesTarget(r, HubTarget{Block: block}) {
				n += count
			}
		}
		if n > 1 {
			p.Fault = "Simultaneous reports have no crossing order."
			sim.progress[r.Name] = p
		}
	}
}
