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
	TargetID string    `json:"targetId"`
	Review   string    `json:"review,omitempty"`
	Number   int       `json:"number"`
	Target   HubTarget `json:"target"`
	Sequence uint64    `json:"sequence"`
	Rejected int       `json:"rejected"`
	Reason   string    `json:"reason,omitempty"`
	Saved    string    `json:"saved,omitempty"`
}

type virtualHub struct {
	peer peerLink
	HubView
	lastBeat time.Time
	channels map[int]*hubChannel
}

func (h *virtualHub) connected() bool {
	return h.Status == "online" || h.Status == "silent" || h.Status == "external"
}

type hubFrame struct {
	session int
	seq     uint64
	at      time.Time
	value   string
}

type hubChannel struct {
	request, sent uint64

	deadline time.Time
	members  []string
	ChannelView
	hub   *virtualHub
	saved hubFrame
}

func (sim *Detectors) hubViews(now time.Time) []HubView {
	out := make([]HubView, 0, len(sim.hubs))
	for _, h := range sim.hubs {
		v := h.HubView
		if !h.lastBeat.IsZero() {
			v.AgeMS = max(0, now.Sub(h.lastBeat).Milliseconds())
		}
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

// Frames from the in-process simulator and the enrolled local peer share this guard.
// A saved frame stays available across reconnects to exercise rejection.
func (c *hubChannel) accept(f hubFrame, now time.Time) bool {
	switch {
	case !c.hub.connected() || c.Review != "":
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
	return c != nil && (!c.hub.connected() || c.Review != "")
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
		f.Acknowledged = false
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

func (sim *Detectors) interruptTarget(target HubTarget, name string) {
	for _, r := range sim.trainPlan.Routes {
		if !sim.locked[r.Name] || !sim.usesTarget(r, target) {
			continue
		}
		sim.interrupted[r.Name] = name
		if p, ok := sim.progress[r.Name]; ok && p.Fault == "" {
			p.Fault = "Hub feedback interrupted."
			sim.progress[r.Name] = p
		}
	}
}

func (sim *Detectors) loseHub(h *virtualHub, status string, now time.Time) {
	h.Status = status
	h.peer = peerLink{}
	for _, c := range h.channels {
		if c.Review != "" {
			continue
		}
		c.deadline = time.Time{}
		c.request, c.sent = 0, 0
		sim.interruptTarget(c.Target, h.Name)
		sim.resetTarget(c.Target, false, now)
	}
}

func (sim *Detectors) updateHubs(now time.Time) bool {
	changed := false
	for _, h := range sim.hubs {
		if sim.expirePeer(h, now) {
			sim.version++
			changed = true
			continue
		}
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

func (sim *Detectors) manageHub(cmd HubCommand, now time.Time, storage *hubStorage) error {
	persist := func() error {
		if storage == nil {
			return nil
		}
		if err := storage.write(sim.wiring()); err != nil {
			return err
		}
		sim.wiringVersion++
		return nil
	}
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
		if err := persist(); err != nil {
			delete(sim.hubs, id)
			return err
		}
		return nil
	}
	h := sim.hubs[cmd.ID]
	if h == nil {
		return Conflict("Select a current layout hub.")
	}
	if (h.Status == "pairing" || h.Status == "external") && cmd.Action != "disconnect" {
		return Conflict("Disconnect the external session first.")
	}
	switch cmd.Action {
	case "pair":
		return sim.pair(h, now)
	case "disconnect", "restart":
		if !h.connected() && h.Status != "pairing" {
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
			if c.Review != "" {
				continue
			}
			c.Sequence = 0
			sim.resetTarget(c.Target, true, now)
		}
	case "remove":
		if len(h.channels) > 0 {
			return Conflict("Unassign all channels first.")
		}
		delete(sim.hubs, h.ID)
		if err := persist(); err != nil {
			sim.hubs[h.ID] = h
			return err
		}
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
			if c.Review == missingEquipment {
				delete(h.channels, cmd.Channel)
				if err := persist(); err != nil {
					h.channels[cmd.Channel] = c
					return err
				}
				return nil
			}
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
			ref := sim.trainPlan.equipment()[target]
			c = &hubChannel{ChannelView: ChannelView{Number: cmd.Channel, Target: target, TargetID: ref.ID}, members: ref.Members, hub: h}
			h.channels[cmd.Channel] = c
			if err := persist(); err != nil {
				delete(h.channels, cmd.Channel)
				return err
			}
			sim.bindings[target] = c
		} else {
			delete(h.channels, cmd.Channel)
			if err := persist(); err != nil {
				h.channels[cmd.Channel] = c
				return err
			}
			delete(sim.bindings, target)
		}
		sim.resetTarget(target, true, now)
	default:
		return Invalid("Unknown hub action.")
	}
	return nil
}
