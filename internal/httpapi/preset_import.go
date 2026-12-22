// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

// No database identity, roster binding or live state crosses the file boundary.
type portablePreset struct {
	Name        string                `json:"name"`
	Profile     throttle.Profile      `json:"profile,omitempty"`
	Performance *throttle.Performance `json:"performance,omitempty"`
}

type presetFile struct {
	Format  string           `json:"format"`
	Version int              `json:"version"`
	Presets []portablePreset `json:"presets"`
}

func (f *presetFile) validate() error {
	if f.Format != "railruntime.presets" || f.Version != 1 {
		return errors.New("Expected a RailRuntime preset file, version 1.")
	}
	if len(f.Presets) == 0 || len(f.Presets) > 500 {
		return errors.New("Choose a file containing 1–500 presets.")
	}
	for i := range f.Presets {
		p := &f.Presets[i]
		p.Name = strings.TrimSpace(p.Name)
		if !validTemplateName(p.Name) {
			return fmt.Errorf("Preset %d needs a name of 1–48 printable characters.", i+1)
		}
		if p.Performance == nil && p.Profile == nil {
			return fmt.Errorf("Preset %d has no settings.", i+1)
		}
		if p.Profile != nil {
			if err := p.Profile.Validate(); err != nil {
				return fmt.Errorf("Preset %d — %w", i+1, err)
			}
		}
		if p.Performance != nil {
			if err := p.Performance.Validate(); err != nil {
				return fmt.Errorf("Preset %d — %w", i+1, err)
			}
		}
	}
	return nil
}

func importPresets(store roster.Store, w http.ResponseWriter, r *http.Request, preview bool) {
	if r.Method != "POST" {
		w.Header().Set("Allow", "POST")
		send(w, 405, "Use POST.")
		return
	}
	var file presetFile
	if !decode(w, r, &file) {
		return
	}
	if err := file.validate(); err != nil {
		send(w, 400, err.Error())
		return
	}
	// Preview permits reserved names so built-ins can be imported under a new name.
	if preview {
		send(w, 200, file.Presets)
		return
	}
	functions, drives := throttle.Presets(), throttle.LocomotivePresets()
	for _, p := range file.Presets {
		if p.Performance == nil {
			for _, t := range functions {
				if strings.EqualFold(t.Name, p.Name) {
					send(w, 409, "Rename the built-in preset “"+p.Name+"”.")
					return
				}
			}
		} else {
			for _, t := range drives {
				if strings.EqualFold(t.Name, p.Name) {
					send(w, 409, "Rename the built-in preset “"+p.Name+"”.")
					return
				}
			}
		}
	}
	ctx := r.Context()
	tx, err := store.DB.Begin(ctx)
	if err != nil {
		result(w, 201, nil, err)
		return
	}
	defer tx.Rollback(ctx)
	type imported struct {
		portablePreset
		ID       string `json:"id"`
		Revision int    `json:"revision"`
	}
	saved := make([]imported, len(file.Presets))
	for i, p := range file.Presets {
		t := &saved[i]
		t.portablePreset = p
		if p.Performance == nil {
			err = tx.QueryRow(ctx, "INSERT INTO function_template(name,profile) VALUES ($1,$2) RETURNING id::text,revision", p.Name, p.Profile).Scan(&t.ID, &t.Revision)
		} else {
			var slots any
			if p.Profile != nil {
				slots = p.Profile
			}
			err = tx.QueryRow(ctx, "INSERT INTO driving_template(name,performance,profile) VALUES ($1,$2,$3) RETURNING id::text,revision", p.Name, p.Performance, slots).Scan(&t.ID, &t.Revision)
		}
		if err != nil {
			var dbErr *pgconn.PgError
			if errors.As(err, &dbErr) && dbErr.Code == "23505" {
				send(w, 409, "“"+p.Name+"” is already in use. Rename it or skip it. No presets were imported.")
				return
			}
			result(w, 201, nil, err)
			return
		}
	}
	result(w, 201, saved, tx.Commit(ctx))
}
