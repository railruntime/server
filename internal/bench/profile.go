// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/railruntime/server/internal/throttle"
)

// Include the roster identity even when two locomotives have identical slots.
func ProfileID(id string, p throttle.Profile) string {
	data, _ := json.Marshal(p)
	hash := sha256.Sum256(append([]byte(id+":"), data...))
	return hex.EncodeToString(hash[:])
}

func (m *Monitor) syncProfile(ctx context.Context, db *pgxpool.Pool, o *Observation) {
	var id string
	var p throttle.Profile
	err := db.QueryRow(ctx, `SELECT e.id::text,e.throttle_profile FROM equipment e
 JOIN bench_binding b ON b.equipment_id=e.id WHERE b.device=$1 AND e.kind='Locomotive'`, m.device).Scan(&id, &p)
	if err == pgx.ErrNoRows {
		if *o.Control.ProfileID == "" {
			return
		}
		// Clear any previous roster mapping once a device is explicitly unbound.
		p = throttle.DefaultProfile()
		for i := range p {
			p[i].Enabled = true
		}
	} else if err != nil {
		return
	}
	if p == nil {
		p = throttle.DefaultProfile()
	}
	if p.Validate() != nil {
		return
	}
	// Older launchers ignore unknown fields and could acknowledge the wrong routes.
	for i, f := range p {
		if !o.Control.OutputMapping && f.Channel(i) != i+1 {
			return
		}
		if !o.Control.OutputEffects && (f.Behavior != "" || f.Brightness != 0 || f.IntervalMs != 0 || f.Partner != 0) {
			return
		}
	}
	key := ProfileID(id, p)
	if *o.Control.ProfileID == key {
		return
	}
	// A later signed observation confirms installation. A race with a command
	// or disconnect leaves the revision unmatched and is retried on the next poll.
	_ = m.post(ctx, map[string]any{"actor": key, "command": "profile", "profileId": key,
		"profile": p, "revision": o.Control.Revision, "instance": o.Instance})
}
