// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"time"

	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

type decoderView struct {
	GroupID      string `json:"groupId,omitempty"`
	GroupMine    bool   `json:"groupMine,omitempty"`
	GroupTarget  int32  `json:"groupTarget,omitempty"`
	link         string
	storageError bool
	OutOfService bool   `json:"outOfService"`
	Controller   string `json:"controller"`
	OwnerLabel   string `json:"ownerLabel,omitempty"`
	RequestedBy  string `json:"requestedBy,omitempty"`
	ReservedFor  string `json:"reservedFor,omitempty"`
	Requested    bool   `json:"requested"`
	Invited      bool   `json:"invited"`
	bench.Configuration
	ProfileID   string         `json:"profileId"`
	Device      string         `json:"device"`
	EquipmentID string         `json:"equipmentId"`
	Name        string         `json:"name"`
	Instance    string         `json:"instance"`
	Control     *bench.Control `json:"control"`
	Mine        bool           `json:"mine"`
	Sample      *bench.Sample  `json:"sample"`
	Trip        bool           `json:"trip"`
}

func actorID(session, tab, device, equipment string) string {
	hash := sha256.Sum256([]byte(session + "\x00" + tab + "\x00" + device + "\x00" + equipment))
	return hex.EncodeToString(hash[:])
}

func (s *Server) decoderRequest(store roster.Store, w http.ResponseWriter, r *http.Request, session string) {
	tab := r.Header.Get("X-RailRuntime-Controller")
	if len(tab) < 16 || len(tab) > 64 {
		send(w, 400, "Missing controller ID.")
		return
	}
	ctx := r.Context()
	if r.Method == "GET" {
		views, err := s.decoderViews(ctx, store, session, tab)
		result(w, 200, views, err)
		return
	}
	if r.Method == "PUT" {
		s.saveDecoderProfile(store, w, r, session, tab)
		return
	}
	if r.Method != "POST" {
		send(w, 405, "Use GET, PUT or POST.")
		return
	}
	var req bench.Request
	if !decode(w, r, &req) {
		return
	}
	if g := s.groupFor(req.Device); g != nil {
		for _, u := range g.units {
			if req.Action == "stop" && u.device == req.Device && u.instance == req.Instance && u.id == req.EquipmentID && s.stopGroup(g, activity.Actor(ctx), "Consist emergency stop requested") {
				send(w, 202, "Group stop forwarded")
				return
			}
		}
		send(w, 409, "Check group control. Use Local stop if uncertain.")
		return
	}
	for _, d := range s.Devices {
		if d.Monitor.Status(time.Now()).Device != req.Device {
			continue
		}
		tx, err := store.DB.Begin(ctx)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer tx.Rollback(ctx)
		var id string
		var cfg bench.Configuration
		err = tx.QueryRow(ctx, `SELECT e.id::text,e.throttle_profile,e.throttle_performance,e.speed_calibration FROM equipment e JOIN bench_binding b ON b.equipment_id=e.id
 WHERE b.device=$1 AND e.id::text=$2 AND e.kind='Locomotive' AND (NOT e.out_of_service OR $3) FOR SHARE`, req.Device, req.EquipmentID, req.Action == "stop").Scan(&id, &cfg.Profile, &cfg.Performance, &cfg.Calibration)
		if err != nil {
			send(w, 409, "Binding unavailable. Check the decoder console.")
			return
		}
		if req.Action == "request" || req.Action == "approve" || req.Action == "claim" || req.Action == "keep" || req.Action == "function" || req.Action == "handoff" || (req.Action == "drive" && req.Demand != nil && *req.Demand != 0) {
			o := d.Monitor.Status(time.Now()).Reading
			if !cfg.Normalize() || o == nil || o.Control == nil || !o.Control.MotionProfile || o.Control.ProfileID == nil || *o.Control.ProfileID != cfg.ID(id) {
				send(w, 409, "Stop the decoder and wait for locomotive settings to sync.")
				return
			}
			if req.Action == "function" && (req.Slot == nil || *req.Slot < 0 || *req.Slot >= len(cfg.Profile) || !cfg.Profile[*req.Slot].Enabled) {
				send(w, 409, "Function disabled.")
				return
			}
			limit := cfg.Performance.Maximum * 10
			if req.Action == "drive" && (*req.Demand < -limit || *req.Demand > limit) {
				send(w, 409, "Demand exceeds locomotive limit.")
				return
			}
			if req.Action == "handoff" && (o.Control.Speed == nil || *o.Control.Speed != 0) {
				send(w, 409, "Wait for the decoder to stop.")
				return
			}
		}
		if err = d.Monitor.Forward(ctx, actorID(session, tab, req.Device, id), req); err != nil {
			send(w, 409, err.Error())
			return
		}
		if msg := forwarded[req.Action]; msg != "" {
			s.enqueueHistory([]string{id}, "Gateway", activity.Actor(ctx), msg)
		}
		send(w, 202, "Forwarded")
		return
	}
	send(w, 409, "Decoder unavailable.")
}

func (s *Server) saveDecoderProfile(store roster.Store, w http.ResponseWriter, r *http.Request, session, tab string) {
	var in struct {
		Device, EquipmentID, Instance, ProfileID string
		Revision                                 uint64
		Profile                                  throttle.Profile
	}
	if !decode(w, r, &in) {
		return
	}
	if s.groupFor(in.Device) != nil {
		send(w, 409, "End group control before changing settings.")
		return
	}
	if err := in.Profile.Validate(); err != nil {
		send(w, 400, err.Error())
		return
	}
	for _, device := range s.Devices {
		status := device.Monitor.Status(time.Now())
		if status.Device != in.Device {
			continue
		}
		o := status.Reading
		if o == nil || !o.Ready || o.Instance != in.Instance || o.Trip || o.Control == nil || o.Control.ProfileID == nil ||
			o.Control.Recovery || o.Control.Revision != in.Revision || o.Control.State == "uncertain" ||
			(o.Control.Owner != "none" && (o.Control.Actor != actorID(session, tab, in.Device, in.EquipmentID) || o.Control.Demand != 0 || o.Control.State != "accepted")) {
			send(w, 409, "Stop the decoder and check control before saving.")
			return
		}
		ctx := r.Context()
		tx, err := store.DB.Begin(ctx)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer tx.Rollback(ctx)
		var settings throttle.Settings
		err = tx.QueryRow(ctx, `SELECT e.throttle_profile,e.throttle_performance,e.speed_calibration FROM equipment e JOIN bench_binding b ON b.equipment_id=e.id
 WHERE b.device=$1 AND e.id::text=$2 AND e.kind='Locomotive' AND NOT e.out_of_service FOR UPDATE`, in.Device, in.EquipmentID).Scan(&settings.Profile, &settings.Performance, &settings.Calibration)
		cfg := bench.Configuration{Profile: settings.Profile, Performance: settings.Performance, Calibration: settings.Calibration}
		if err != nil || !cfg.Normalize() || cfg.ID(in.EquipmentID) != in.ProfileID {
			send(w, 409, "Binding or profile changed. Reload before saving.")
			return
		}
		err = s.simulator.SaveIdleSettings(in.EquipmentID, settings, throttle.Settings{Profile: in.Profile}, func(p throttle.Profile, _ throttle.Performance) error {
			if _, err := tx.Exec(ctx, "UPDATE equipment SET throttle_profile=$1 WHERE id::text=$2", p, in.EquipmentID); err != nil {
				return err
			}
			return tx.Commit(ctx)
		})
		if err != nil {
			send(w, 409, "Could not save. Release layout control and check the profile.")
			return
		}
		s.publish("throttle")
		s.publish("railroad")
		send(w, 200, "Saved")
		return
	}
	send(w, 409, "Decoder unavailable.")
}

func (s *Server) decoderViews(ctx context.Context, store roster.Store, session, tab string) ([]decoderView, error) {
	views := []decoderView{}
	if len(s.Devices) == 0 {
		return views, nil
	}
	rows, err := store.DB.Query(ctx, `SELECT b.device,b.equipment_id::text,e.throttle_profile,e.throttle_performance,e.speed_calibration,p.label,e.out_of_service FROM bench_binding b JOIN bench_pairing p USING(device) JOIN equipment e ON e.id=b.equipment_id WHERE b.device=ANY($1::text[]) AND e.kind='Locomotive'`, s.Devices.IDs())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	labels := map[string]string{}
	out := map[string]bool{}
	bindings := map[string]string{}
	profiles := map[string]bench.Configuration{}
	for rows.Next() {
		var d, id, label string
		var unavailable bool
		var cfg bench.Configuration
		if err := rows.Scan(&d, &id, &cfg.Profile, &cfg.Performance, &cfg.Calibration, &label, &unavailable); err != nil {
			return nil, err
		}
		if !cfg.Normalize() {
			continue
		}
		profiles[id] = cfg
		bindings[d] = id
		labels[d] = label
		out[d] = unavailable
	}
	for _, d := range s.Devices {
		status := d.Monitor.Status(time.Now())
		id := bindings[status.Device]
		if id == "" {
			continue
		}
		v := decoderView{OutOfService: out[status.Device], Configuration: profiles[id], ProfileID: profiles[id].ID(id), Name: d.Name, Device: status.Device, EquipmentID: id}
		if labels[status.Device] != "" {
			v.Name = labels[status.Device]
		}
		if o := status.Reading; o != nil {
			v.link, v.storageError = o.Link, o.Diagnostics.Decoder.StorageError
			v.Instance, v.Sample, v.Trip = o.Instance, o.Sample, o.Trip
			if o.Control != nil && o.Ready {
				c := *o.Control
				actor := actorID(session, tab, status.Device, id)
				v.Controller = bench.ControllerLabel(actor)
				v.OwnerLabel = bench.ControllerLabel(c.Actor)
				v.RequestedBy = bench.ControllerLabel(c.Requester)
				v.ReservedFor = bench.ControllerLabel(c.Reserved)
				v.Mine = c.Actor == actor
				v.Requested = c.Requester == actor
				v.Invited = c.Reserved == actor
				c.Actor, c.Requester, c.Reserved = "", "", ""
				v.Control = &c
			}
		}
		if g := s.groupFor(status.Device); g != nil {
			v.GroupID = g.id
			v.GroupMine = g.owner == actorID(session, tab, "consist", g.id)
			v.GroupTarget = g.target.Load()
		}
		views = append(views, v)
	}
	return views, rows.Err()
}
