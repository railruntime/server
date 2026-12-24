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

// Configuration is shared by roster snapshots and connected host simulators.
type Configuration struct {
	Profile     throttle.Profile      `json:"profile"`
	Performance *throttle.Performance `json:"performance"`
	Calibration *throttle.Calibration `json:"calibration,omitempty"`
}

func (c *Configuration) SetDefaults() {
	if c.Profile == nil {
		c.Profile = throttle.DefaultProfile()
	}
	if c.Performance == nil {
		p := throttle.DefaultPerformance()
		c.Performance = &p
	}
}
func (c *Configuration) Normalize() bool {
	c.SetDefaults()
	return c.Profile.Validate() == nil && c.Performance.Validate() == nil && (c.Calibration == nil || c.Calibration.Valid())
}

// Include the roster identity even when two locomotives share settings.
func (c Configuration) ID(id string) string {
	data, _ := json.Marshal(c)
	hash := sha256.Sum256(append([]byte(id+":"), data...))
	return hex.EncodeToString(hash[:])
}

func (m *Monitor) syncProfile(ctx context.Context, db *pgxpool.Pool, o *Observation) {
	var id string
	var cfg Configuration
	err := db.QueryRow(ctx, `SELECT e.id::text,e.throttle_profile,e.throttle_performance,e.speed_calibration FROM equipment e
 JOIN bench_binding b ON b.equipment_id=e.id WHERE b.device=$1 AND e.kind='Locomotive'`, m.device).Scan(&id, &cfg.Profile, &cfg.Performance, &cfg.Calibration)
	if err == pgx.ErrNoRows {
		if *o.Control.ProfileID == "" {
			return
		}
		// Clear any previous roster mapping once a device is explicitly unbound.
		cfg.Profile = throttle.DefaultProfile()
		for i := range cfg.Profile {
			cfg.Profile[i].Enabled = true
		}
	} else if err != nil {
		return
	}
	if !cfg.Normalize() || !o.Control.MotionProfile || !o.Control.OutputEffects || !o.Control.OutputMapping {
		return
	}
	key := cfg.ID(id)
	if *o.Control.ProfileID == key {
		return
	}
	// A later signed observation confirms installation. A race with a command
	// or disconnect leaves the revision unmatched and is retried on the next poll.
	_ = m.post(ctx, map[string]any{"actor": key, "command": "profile", "profileId": key,
		"settings": cfg, "revision": o.Control.Revision, "instance": o.Instance})
}
