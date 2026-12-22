// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

// Pin the exact shared revision previewed by the operator until commit.
func rosterTemplate(ctx context.Context, tx pgx.Tx, ref string) (throttle.Profile, error) {
	if name, ok := strings.CutPrefix(ref, "preset:"); ok {
		for _, t := range throttle.Presets() {
			if t.Name == name {
				return t.Profile, nil
			}
		}
		return nil, roster.Invalid("Unknown function preset.")
	}
	id, revision, ok := strings.Cut(ref, ":")
	if !ok || id == "" || revision == "" {
		return nil, roster.Invalid("Invalid template reference.")
	}
	var p throttle.Profile
	err := tx.QueryRow(ctx, "SELECT profile FROM function_template WHERE id::text=$1 AND revision::text=$2 FOR SHARE", id, revision).Scan(&p)
	return p, err
}

func (s *Server) decoderIdle(device string) bool {
	for _, d := range s.Devices {
		status := d.Monitor.Status(time.Now())
		if status.Device != device {
			continue
		}
		o := status.Reading
		if o == nil || !o.Ready || o.Trip || o.Control == nil || o.Control.Owner != "none" || o.Control.Demand != 0 || o.Control.State == "uncertain" {
			return false
		}
		// A newly started, inhibited host has no radio sample until a cab pairs.
		if o.Sample == nil {
			return o.Control.State == "inhibited"
		}
		return o.Sample.Demand == 0 && o.Sample.Motion == 1 && !o.Sample.Trip
	}
	return false
}

func (s *Server) saveEquipment(store roster.Store, w http.ResponseWriter, r *http.Request) {
	var in roster.Input
	if !decode(w, r, &in) {
		return
	}
	item, err := in.Validate()
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	id := r.PathValue("id")
	apply := in.FunctionTemplate != ""
	if apply && item.Kind != "Locomotive" {
		send(w, 400, "Only locomotives accept function templates.")
		return
	}
	ctx := r.Context()
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer tx.Rollback(ctx)
	if err = activity.SetActor(ctx, tx); err != nil {
		result(w, 200, nil, err)
		return
	}
	var profile throttle.Profile
	var data []byte
	if apply {
		profile, err = rosterTemplate(ctx, tx, in.FunctionTemplate)
		if errors.Is(err, pgx.ErrNoRows) {
			send(w, 409, "Template changed or removed. Refresh and select it again.")
			return
		}
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		if err = profile.Validate(); err != nil {
			send(w, 400, err.Error())
			return
		}
		data, err = json.Marshal(profile)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
	}
	status := 200
	save := func() error {
		if id == "" {
			status = 201
			item, err = roster.Add(ctx, tx, item, in.Photo, data)
		} else {
			item, err = roster.Update(ctx, tx, id, item, in.Photo, data)
		}
		if err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	if !apply || id == "" {
		err = save()
	} else {
		// Binding changes also lock this row. Keep it locked through the idle-cab
		// check and commit, so the simulator only publishes committed settings.
		var initial throttle.Settings
		var version string
		err = tx.QueryRow(ctx, "SELECT "+roster.ProfileVersionSQL+",throttle_profile,throttle_performance FROM equipment WHERE id::text=$1 FOR UPDATE", id).Scan(&version, &initial.Profile, &initial.Performance)
		if errors.Is(err, pgx.ErrNoRows) {
			send(w, 404, roster.ErrNotFound.Error())
			return
		}
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		if version != in.ProfileVersion {
			send(w, 409, "The locomotive functions changed. Reload the roster before replacing functions.")
			return
		}
		var device string
		err = tx.QueryRow(ctx, "SELECT device FROM bench_binding WHERE equipment_id::text=$1", id).Scan(&device)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			result(w, 200, nil, err)
			return
		}
		if device != "" && !s.decoderIdle(device) {
			send(w, 409, "Connect and release the bound decoder and clear any trip before changing functions.")
			return
		}
		var writeErr error
		err = s.simulator.SaveIdleProfile(id, initial, profile, func(throttle.Profile, throttle.Performance) error {
			writeErr = save()
			return writeErr
		})
		if err != nil && writeErr == nil {
			send(w, 409, err.Error())
			return
		}
		if err == nil {
			s.publish("throttle")
		}
	}
	result(w, status, item, err)
}
