// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"crypto/rand"
	"slices"
	"strings"
	"time"
	"unicode"
)

const heartbeatTimeout = 5 * time.Second

// These are local simulator identifiers. They have no radio or GPIO meaning.
type HubTarget struct {
	Turnout string `json:"turnout,omitempty"`
	Block   string `json:"block,omitempty"`
	Section string `json:"section,omitempty"`
}

type HubCommand struct {
	Revision int64     `json:"revision"`
	Version  int64     `json:"version"`
	Action   string    `json:"action"`
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Channel  int       `json:"channel"`
	Target   HubTarget `json:"target"`
}

type HubView struct {
	ID         string        `json:"id"`
	Name       string        `json:"name"`
	Status     string        `json:"status"`
	Session    int           `json:"session"`
	Heartbeats uint64        `json:"heartbeats"`
	AgeMS      int64         `json:"ageMs"`
	Channels   []ChannelView `json:"channels"`
}

type ChannelView struct {
	Number   int       `json:"number"`
	Target   HubTarget `json:"target"`
	Sequence uint64    `json:"sequence"`
	Rejected int       `json:"rejected"`
	Reason   string    `json:"reason,omitempty"`
	Saved    string    `json:"saved,omitempty"`
}

type virtualHub struct {
	HubView
	lastBeat time.Time
	channels map[int]*hubChannel
}

func (h *virtualHub) connected() bool { return h.Status == "online" || h.Status == "silent" }

type hubFrame struct {
	session int
	seq     uint64
	at      time.Time
	value   string
}

type hubChannel struct {
	ChannelView
	hub   *virtualHub
	saved hubFrame
}

func (sim *Detectors) hubViews(now time.Time) []HubView {
	out := make([]HubView, 0, len(sim.hubs))
	for _, h := range sim.hubs {
		v := h.HubView
		v.AgeMS = max(0, now.Sub(h.lastBeat).Milliseconds())
		v.Channels = []ChannelView{}
		for _, c := range h.channels {
			v.Channels = append(v.Channels, c.ChannelView)
		}
		slices.SortFunc(v.Channels, func(a, b ChannelView) int { return a.Number - b.Number })
		out = append(out, v)
	}
	slices.SortFunc(out, func(a, b HubView) int { return strings.Compare(a.Name, b.Name) })
	return out
}

// Only frames generated inside this simulation can enter the receiver.
// A saved frame stays available across reconnects to exercise rejection.
func (c *hubChannel) accept(f hubFrame, now time.Time) bool {
	switch {
	case !c.hub.connected():
		c.Reason = "Offline"
	case f.session != c.hub.Session:
		c.Reason = "Previous session"
	case f.at.After(now) || now.Sub(f.at) >= heartbeatTimeout:
		c.Reason = "Expired report"
	case f.seq <= c.Sequence:
		c.Reason = "Duplicate or out of order"
	default:
		c.Sequence = f.seq
		if c.Saved == "" {
			c.saved = f
			c.Saved = f.value
		}
		return true
	}
	c.Rejected++
	return false
}

func (sim *Detectors) unavailable(target HubTarget) bool {
	c := sim.bindings[target]
	return c != nil && !c.hub.connected()
}

func (sim *Detectors) report(target HubTarget, state string, now time.Time) bool {
	c := sim.bindings[target]
	if c == nil {
		return true
	}
	return c.accept(hubFrame{c.hub.Session, c.Sequence + 1, now, state}, now)
}

func (sim *Detectors) usesTarget(r Route, target HubTarget) bool {
	if target.Turnout != "" {
		return sim.routeSettings[r.Name][target.Turnout] != ""
	}
	for _, entry := range r.Entries {
		if sim.trainPlan.Segments[entry/2].Block == target.Block {
			return true
		}
	}
	return false
}

func (sim *Detectors) resetTarget(target HubTarget, online bool, now time.Time) {
	if name := target.Turnout; name != "" {
		f := sim.feedback[name]
		delete(sim.pendingThrows, name)
		f.Moving = false
		f.Requested = ""
		sim.feedback[name] = f
		sim.positions[name] = "unknown"
		if online && f.Fault != "offline" && sim.report(target, f.last, now) {
			sim.positions[name] = f.last
		}
		return
	}
	k := sectionKey{target.Block, target.Section}
	if s := sim.sensors[k]; s != nil {
		*s = sensor{SensorReport: SensorReport{SensorSimulation: s.SensorSimulation, Status: "waiting", Input: "unknown"}}
	}
	sim.setReading(sim.trainPlan, k, "unknown")
	if s := sim.sensors[k]; online && s != nil && s.Fault == "stuck" {
		s.Status = "stuck"
		sim.readings[k] = "occupied"
	}
}

func (sim *Detectors) loseHub(h *virtualHub, status string, now time.Time) {
	h.Status = status
	for _, c := range h.channels {
		for _, r := range sim.trainPlan.Routes {
			if !sim.locked[r.Name] || !sim.usesTarget(r, c.Target) {
				continue
			}
			sim.interrupted[r.Name] = h.Name
			if p, ok := sim.progress[r.Name]; ok && p.Fault == "" {
				p.Fault = "Hub connection lost."
				sim.progress[r.Name] = p
			}
		}
		sim.resetTarget(c.Target, false, now)
	}
}

func (sim *Detectors) updateHubs(now time.Time) bool {
	changed := false
	for _, h := range sim.hubs {
		if !h.connected() {
			continue
		}
		elapsed := now.Sub(h.lastBeat)
		if elapsed >= heartbeatTimeout {
			sim.loseHub(h, "timeout", now)
			sim.version++
			changed = true
		} else if h.Status == "online" && elapsed >= time.Second {
			h.lastBeat = now
			h.Heartbeats++
		}
	}
	return changed
}

func (sim *Detectors) manageHub(cmd HubCommand, now time.Time) error {
	if cmd.Action == "create" {
		name := strings.TrimSpace(cmd.Name)
		if name == "" || !valid(name, 48) || strings.IndexFunc(name, unicode.IsControl) >= 0 || len(sim.hubs) >= 32 {
			return Invalid("Use a name up to 48 characters and at most 32 hubs per layout.")
		}
		for _, other := range sim.hubs {
			if strings.EqualFold(other.Name, name) {
				return Conflict("Choose another hub name.")
			}
		}
		id := rand.Text()
		sim.hubs[id] = &virtualHub{HubView: HubView{ID: id, Name: name, Status: "online", Session: 1, Heartbeats: 1}, lastBeat: now, channels: map[int]*hubChannel{}}
		return nil
	}
	h := sim.hubs[cmd.ID]
	if h == nil {
		return Conflict("Select a current layout hub.")
	}
	switch cmd.Action {
	case "disconnect", "restart":
		if !h.connected() {
			return Conflict("Hub already disconnected.")
		}
		status := "offline"
		if cmd.Action == "restart" {
			status = "restarted"
		}
		sim.loseHub(h, status, now)
	case "silence":
		if h.Status != "online" {
			return Conflict("Hub is not sending heartbeats.")
		}
		h.Status = "silent"
	case "connect":
		if h.connected() {
			return Conflict("Hub still connected.")
		}
		h.Session++
		h.Status = "online"
		h.Heartbeats = 1
		h.lastBeat = now
		for _, c := range h.channels {
			c.Sequence = 0
			sim.resetTarget(c.Target, true, now)
		}
	case "remove":
		if len(h.channels) > 0 {
			return Conflict("Unassign all channels first.")
		}
		delete(sim.hubs, h.ID)
	case "replay":
		c := h.channels[cmd.Channel]
		if c == nil || c.Saved == "" {
			return Conflict("No saved report for this channel.")
		}
		// A replay is diagnostic only. It must never publish a new indication.
		c.accept(c.saved, now)
	case "bind", "unbind":
		if cmd.Channel < 1 || cmd.Channel > 32 {
			return Invalid("Choose channel 1 through 32.")
		}
		target := cmd.Target
		c := h.channels[cmd.Channel]
		if cmd.Action == "unbind" {
			if c == nil {
				return Conflict("Channel already unassigned.")
			}
			target = c.Target
		} else {
			if h.Status != "online" || c != nil || sim.bindings[target] != nil {
				return Conflict("Choose an online hub, unused channel and unassigned target.")
			}
			if target.Turnout != "" {
				if _, ok := sim.feedback[target.Turnout]; !ok || target.Block != "" || target.Section != "" {
					return Invalid("Choose one saved turnout.")
				}
			} else {
				found := false
				for _, seg := range sim.trainPlan.Segments {
					if target.Section != "" && target.Block != "" && seg.Block == target.Block && seg.Section == target.Section {
						found = true
						break
					}
				}
				if !found {
					return Invalid("Choose one saved detection section.")
				}
			}
		}
		if sim.feedback[target.Turnout].Moving {
			return Conflict("Wait for the throw to finish.")
		}
		for _, r := range sim.trainPlan.Routes {
			if sim.locked[r.Name] && sim.usesTarget(r, target) {
				return Conflict("Release " + r.Name + " before changing channels.")
			}
		}
		if cmd.Action == "bind" {
			c = &hubChannel{ChannelView: ChannelView{Number: cmd.Channel, Target: target}, hub: h}
			h.channels[cmd.Channel] = c
			sim.bindings[target] = c
		} else {
			delete(h.channels, cmd.Channel)
			delete(sim.bindings, target)
		}
		sim.resetTarget(target, true, now)
	default:
		return Invalid("Unknown hub action.")
	}
	return nil
}
