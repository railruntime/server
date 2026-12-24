// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
)

// A group holds independent host grants. No heartbeat is generated here.
type decoderGroup struct {
	id, owner      string
	revision       int64
	units          []groupUnit
	busy, stopping atomic.Bool
	target         atomic.Int32
}
type groupUnit struct {
	id, device, instance, profile, actor string
	monitor                              *bench.Monitor
	config                               bench.Configuration
	trim                                 int
	reversed                             bool
}
type groupCommand struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
	Action   string `json:"action"`
	Demand   *int   `json:"demand,omitempty"`
	Slot     *int   `json:"slot,omitempty"`
	On       *bool  `json:"on,omitempty"`
	Members  []struct {
		EquipmentID string `json:"equipmentId"`
		Instance    string `json:"instance"`
		Revision    uint64 `json:"revision"`
	} `json:"members"`
}

// Match the standalone C++ bench's signed thousandths and nearest rounding.
func (u groupUnit) project(target int) int {
	negative := target < 0
	if negative {
		target = -target
	}
	value := (target*(100+u.trim) + 50) / 100
	if negative != u.reversed {
		return -value
	}
	return value
}

var changedGroup = errors.New("Check the saved lineup, service status and decoder bindings.")

func (s *Server) groupUnits(ctx context.Context, store roster.Store, id string, revision int64) ([]groupUnit, error) {
	rows, err := store.DB.Query(ctx, `SELECT e.id::text,coalesce(b.device,''),e.out_of_service,
 coalesce((c.drive->e.id::text->>'trim')::int,0),coalesce((c.drive->e.id::text->>'reversed')::boolean,false),
 e.throttle_profile,e.throttle_performance,e.speed_calibration
 FROM consist c JOIN consist_member m ON m.consist_id=c.id JOIN equipment e ON e.id=m.equipment_id
 LEFT JOIN bench_binding b ON b.equipment_id=e.id AND b.device=ANY($3::text[])
 WHERE c.id::text=$1 AND c.revision=$2 AND e.kind='Locomotive' ORDER BY m.ordinal`, id, revision, s.Devices.IDs())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var units []groupUnit
	for rows.Next() {
		var u groupUnit
		var out bool
		if err := rows.Scan(&u.id, &u.device, &out, &u.trim, &u.reversed, &u.config.Profile, &u.config.Performance, &u.config.Calibration); err != nil {
			return nil, err
		}
		if out || u.device == "" || u.trim < -20 || u.trim > 20 || !u.config.Normalize() {
			return nil, changedGroup
		}
		for _, d := range s.Devices {
			if d.Monitor.Status(time.Now()).Device == u.device {
				u.monitor = d.Monitor
				break
			}
		}
		if u.monitor == nil {
			return nil, changedGroup
		}
		u.profile = u.config.ID(u.id)
		units = append(units, u)
	}
	if rows.Err() != nil || len(units) < 2 || len(units) > 4 {
		return nil, changedGroup
	}
	return units, nil
}

func (g *decoderGroup) matches(units []groupUnit) bool {
	if len(units) != len(g.units) {
		return false
	}
	for i, u := range units {
		a := g.units[i]
		if u.id != a.id || u.device != a.device || u.profile != a.profile || u.reversed != a.reversed || u.trim != a.trim {
			return false
		}
	}
	return true
}

func (u groupUnit) reading() *bench.Observation {
	o := u.monitor.Status(time.Now()).Reading
	if o == nil || o.Instance != u.instance || !o.Ready || o.Link != "on" || o.Trip || o.Diagnostics.Decoder.StorageError || o.Sample == nil || o.Sample.Trip || o.Sample.Motion == 0 {
		return nil
	}
	c := o.Control
	if c == nil || c.Recovery || !c.MotionProfile || c.ProfileID == nil || *c.ProfileID != u.profile || c.Speed == nil {
		return nil
	}
	return o
}

func (u groupUnit) owned(o *bench.Observation, target int) bool {
	if o == nil {
		return false
	}
	c := o.Control
	return c.Owner == "web" && c.Actor == u.actor && c.State == "accepted" && c.Demand == u.project(target) && o.Sample.Demand == c.Demand
}

func (g *decoderGroup) prepare(cmd groupCommand) ([]bench.Request, error) {
	if len(g.units) != len(cmd.Members) {
		return nil, changedGroup
	}
	requests := make([]bench.Request, len(g.units))
	for i, u := range g.units {
		m := cmd.Members[i]
		o := u.reading()
		if m.EquipmentID != u.id || m.Instance != u.instance || o == nil || o.Control.Revision != m.Revision {
			return nil, errors.New("Decoder readings changed or unavailable. Check every unit.")
		}
		c := o.Control
		req := bench.Request{EquipmentID: u.id, Device: u.device, Instance: u.instance, Revision: m.Revision, Action: cmd.Action}
		if cmd.Action != "claim" && !u.owned(o, int(g.target.Load())) {
			return nil, errors.New("All units must confirm group control.")
		}
		switch cmd.Action {
		case "claim":
			if c.Owner != "none" || c.Offered != "web" || c.Reserved != "" || c.State != "inhibited" || c.Demand != 0 || *c.Speed != 0 || o.Sample.Demand != 0 || o.Sample.Motion != 1 {
				return nil, errors.New("Stop and offer every decoder to the browser first.")
			}
		case "drive":
			if cmd.Demand == nil || *cmd.Demand < -1000 || *cmd.Demand > 1000 {
				return nil, errors.New("Invalid group target.")
			}
			v := u.project(*cmd.Demand)
			limit := u.config.Performance.Maximum * 10
			if v < -limit || v > limit || v*c.Demand < 0 || v*(*c.Speed) < 0 {
				return nil, errors.New("Check unit limits and wait for standstill before reversing.")
			}
			req.Demand = &v
		case "function":
			if cmd.Slot == nil || *cmd.Slot < 0 || *cmd.Slot > 7 || cmd.On == nil || o.Sample.Functions == nil {
				return nil, errors.New("Choose a shared function with fresh telemetry.")
			}
			slot := *cmd.Slot
			f, lead := u.config.Profile[slot], g.units[0].config.Profile[slot]
			if !f.Enabled || f.Label != lead.Label || f.Pulse || lead.Pulse {
				return nil, errors.New("Use matching enabled toggle slots on all units.")
			}
			req.Slot, req.On = cmd.Slot, cmd.On
		case "keep":
		default:
			return nil, errors.New("Unknown consist command.")
		}
		requests[i] = req
	}
	return requests, nil
}

func (g *decoderGroup) fanout(ctx context.Context, requests []bench.Request) bool {
	results := make(chan bool, len(g.units))
	for i, u := range g.units {
		go func() {
			req := bench.Request{Action: "stop", Instance: u.instance, Device: u.device, EquipmentID: u.id}
			if requests != nil {
				req = requests[i]
			}
			results <- u.monitor.Forward(ctx, u.actor, req) == nil
		}()
	}
	ok := true
	for range g.units {
		if !<-results {
			ok = false
		}
	}
	return ok
}

// Stopping bypasses the outstanding command and database. Never retry motion.
func (s *Server) stopGroup(g *decoderGroup, actor, reason string) bool {
	if !g.stopping.CompareAndSwap(false, true) {
		return false
	}
	defer s.groups.CompareAndDelete(g.id, g)
	ok := g.fanout(context.Background(), nil)
	if !ok {
		reason += " · delivery uncertain"
	}
	s.enqueueHistory(orderedIDs(g.units), "Gateway", actor, reason)
	return ok
}

func (g *decoderGroup) confirm(ctx context.Context, requests []bench.Request, target int) bool {
	tick := time.NewTicker(40 * time.Millisecond)
	defer tick.Stop()
	for {
		all := true
		for i, u := range g.units {
			o := u.reading()
			if o == nil || g.stopping.Load() {
				return false
			}
			req := requests[i]
			if o.Control.Revision <= req.Revision {
				all = false
				continue
			}
			if !u.owned(o, target) {
				return false
			}
			if req.Action == "function" && (o.Sample.Functions == nil || ((*o.Sample.Functions&(1<<*req.Slot) != 0) != *req.On)) {
				all = false
			}
		}
		if all {
			return true
		}
		select {
		case <-ctx.Done():
			return false
		case <-tick.C:
		}
	}
}

// Revalidate saved membership while idle between commands. Local watchdogs
// continue independently during server stalls and outages.
func (s *Server) watchGroup(store roster.Store, g *decoderGroup) {
	tick := time.NewTicker(250 * time.Millisecond)
	defer tick.Stop()
	for n := 0; !g.stopping.Load(); n++ {
		<-tick.C
		if g.busy.Load() {
			continue
		}
		if n%4 == 0 {
			ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
			units, err := s.groupUnits(ctx, store, g.id, g.revision)
			cancel()
			if err != nil || !g.matches(units) {
				s.stopGroup(g, "", "Consist settings changed or unavailable · stop requested")
				return
			}
		}
		if !g.busy.CompareAndSwap(false, true) {
			continue
		}
		for _, u := range g.units {
			if !u.owned(u.reading(), int(g.target.Load())) {
				s.stopGroup(g, "", "Consist supervision lost · stop requested")
				return
			}
		}
		g.busy.Store(false)
	}
}

func (s *Server) groupFor(device string) *decoderGroup {
	var result *decoderGroup
	s.groups.Range(func(_, value any) bool {
		g := value.(*decoderGroup)
		for _, u := range g.units {
			if u.device == device {
				result = g
				return false
			}
		}
		return true
	})
	return result
}

func (s *Server) groupRequest(store roster.Store, w http.ResponseWriter, r *http.Request, session string) {
	if r.Method != "POST" {
		send(w, 405, "Use POST.")
		return
	}
	tab := r.Header.Get("X-RailRuntime-Controller")
	if len(tab) < 16 || len(tab) > 64 {
		send(w, 400, "Missing controller ID.")
		return
	}
	var cmd groupCommand
	if !decode(w, r, &cmd) {
		return
	}
	owner := actorID(session, tab, "consist", cmd.ID)
	username := activity.Actor(r.Context())
	current, exists := s.groups.Load(cmd.ID)
	if cmd.Action == "stop" {
		if !exists || !s.stopGroup(current.(*decoderGroup), username, "Consist emergency stop requested") {
			send(w, 409, "Stop unconfirmed. Use Local stop on every bench.")
			return
		}
		send(w, 202, "Stop forwarded. Verify every unit.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	units, err := s.groupUnits(ctx, store, cmd.ID, cmd.Revision)
	if err != nil || len(units) != len(cmd.Members) {
		send(w, 409, changedGroup.Error())
		return
	}
	var g *decoderGroup
	if cmd.Action == "claim" {
		if exists {
			send(w, 409, "Consist already in use.")
			return
		}
		g = &decoderGroup{id: cmd.ID, revision: cmd.Revision, owner: owner, units: units}
		for i := range units {
			units[i].instance = cmd.Members[i].Instance
			units[i].actor = actorID(session, tab, "group:"+units[i].device, units[i].id)
			if s.groupFor(units[i].device) != nil {
				send(w, 409, "Decoder already grouped.")
				return
			}
		}
	} else {
		if !exists {
			send(w, 409, "Claim all units first.")
			return
		}
		g = current.(*decoderGroup)
		if owner != g.owner || g.revision != cmd.Revision || !g.matches(units) {
			send(w, 409, "Check the group owner and membership.")
			return
		}
	}
	if !g.busy.CompareAndSwap(false, true) {
		send(w, 409, "Group command pending.")
		return
	}
	defer g.busy.Store(false)
	requests, err := g.prepare(cmd)
	if err != nil {
		send(w, 409, err.Error())
		return
	}
	if cmd.Action == "claim" {
		if _, loaded := s.groups.LoadOrStore(cmd.ID, g); loaded {
			send(w, 409, "Consist already in use.")
			return
		}
	}
	target := int(g.target.Load())
	if cmd.Action == "drive" {
		target = *cmd.Demand
	}
	if g.stopping.Load() || !g.fanout(ctx, requests) || !g.confirm(ctx, requests, target) {
		s.stopGroup(g, username, "Incomplete consist command · stop requested")
		send(w, 409, "Group command unconfirmed. Check every decoder and use Local stop.")
		return
	}
	g.target.Store(int32(target))
	switch cmd.Action {
	case "claim":
		s.enqueueHistory(orderedIDs(units), "Gateway", username, "Consist claimed at zero")
		go s.watchGroup(store, g)
	case "drive":
		for _, u := range units {
			s.enqueueHistory([]string{u.id}, "Gateway", username, fmt.Sprintf("Consist demand confirmed · %g%%", float64(u.project(target))/10))
		}
	case "function":
		state := "off"
		if *cmd.On {
			state = "on"
		}
		s.enqueueHistory(orderedIDs(units), "Gateway", username, "Consist · "+units[0].config.Profile[*cmd.Slot].Label+" "+state)
	}
	send(w, 200, "Confirmed by all units")
}
func orderedIDs(units []groupUnit) []string {
	ids := make([]string, len(units))
	for i, u := range units {
		ids[i] = u.id
	}
	return ids
}
