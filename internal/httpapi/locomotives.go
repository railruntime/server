// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"fmt"
	"net/http"

	"github.com/railruntime/server/internal/roster"
)

// Keep observations independent of command revisions, actor credentials and lease renewal.
type decoderReading struct {
	Link         string   `json:"link,omitempty"`
	StorageError bool     `json:"storageError,omitempty"`
	OutOfService bool     `json:"outOfService"`
	ProfileID    string   `json:"profileId"`
	Synced       bool     `json:"synced"`
	ControlState string   `json:"controlState,omitempty"`
	Name         string   `json:"name"`
	Online       bool     `json:"online"`
	Owner        string   `json:"owner,omitempty"`
	RequestedBy  string   `json:"requestedBy,omitempty"`
	ReservedFor  string   `json:"reservedFor,omitempty"`
	Recovery     bool     `json:"recovery,omitempty"`
	Trip         bool     `json:"trip"`
	Uncertain    bool     `json:"uncertain,omitempty"`
	Speed        *int     `json:"speed,omitempty"`
	Demand       *int     `json:"demand,omitempty"`
	Motion       int      `json:"motion"`
	Functions    []string `json:"functions"`
}

func observeDecoder(v decoderView) decoderReading {
	d := decoderReading{
		Link: v.link, StorageError: v.storageError, Trip: v.Trip, Online: v.Instance != "",
		Name: v.Name, OutOfService: v.OutOfService, ProfileID: v.ProfileID,
		Owner: v.OwnerLabel, RequestedBy: v.RequestedBy, ReservedFor: v.ReservedFor,
	}
	c := v.Control
	if c != nil {
		d.ControlState = c.State
		d.Synced = c.MotionProfile && c.ProfileID != nil && *c.ProfileID != "" && *c.ProfileID == v.ProfileID
		d.Recovery = c.Recovery
		d.Uncertain = c.State == "uncertain" || c.State == "stale"
	}
	if v.Sample == nil {
		return d
	}
	d.Trip = d.Trip || v.Sample.Trip
	d.Demand = &v.Sample.Demand
	d.Motion = v.Sample.Motion
	if c != nil {
		d.Speed = c.Speed
	}
	if bits := v.Sample.Functions; bits != nil {
		d.Functions = []string{}
		for i := 0; i < 8; i++ {
			if *bits&(1<<i) == 0 {
				continue
			}
			label := fmt.Sprintf("Slot %d", i+1)
			if c != nil && c.ProfileID != nil && *c.ProfileID == v.ProfileID && i < len(v.Profile) {
				label = v.Profile[i].Label
			}
			d.Functions = append(d.Functions, label)
		}
	}
	return d
}

func (s *Server) liveLocomotives(store roster.Store, w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != "GET" {
		w.Header().Set("Allow", "GET")
		send(w, 405, "Use GET")
		return
	}
	views, err := s.decoderViews(r.Context(), store, "", "")
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	decoders := map[string]decoderReading{}
	for _, v := range views {
		decoders[v.EquipmentID] = observeDecoder(v)
	}
	send(w, 200, map[string]any{"layout": s.simulator.Live(), "decoders": decoders})
}
