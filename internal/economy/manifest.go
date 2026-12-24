// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
)

// ManifestJob identifies the exact work an operator saw, in consist order.
type ManifestJob struct {
	ID      int64 `json:"id"`
	ClaimID int64 `json:"claimId"`
}

// Dispatch already holds this economy's simulation lock. Pin the consist
// revision too, so an edit or move cannot change the lineup during handoff.
func (s Store) manifestClaims(ctx context.Context, tx pgx.Tx, d Dispatch) error {
	if len(d.Manifest) == 0 || d.SessionID <= 0 {
		return ClaimConflict
	}
	var id string
	err := tx.QueryRow(ctx, `SELECT c.id FROM consist c JOIN operating_state os ON os.active_id=$3
 WHERE c.id::text=$1 AND c.revision=$2 FOR SHARE OF c,os`, d.ConsistID, d.ConsistRevision, d.SessionID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ClaimConflict
	}
	if err != nil {
		return err
	}
	type entry struct {
		ID, ClaimID int64
		Owner       string
	}
	entries, err := list[entry](ctx, tx, `SELECT f.id,coalesce(j.id,0),coalesce(j.actor,'')
 FROM consist_member m JOIN freight f ON f.car_id=m.equipment_id
 LEFT JOIN switching_claim j ON j.order_id=f.id AND j.outcome='active'
 WHERE m.consist_id=$1 AND f.economy_id=$2 ORDER BY m.ordinal`, id, s.id())
	if err != nil {
		return err
	}
	if len(entries) != len(d.Manifest) {
		return ClaimConflict
	}
	for i, e := range entries {
		if d.Manifest[i] != (ManifestJob{ID: e.ID, ClaimID: e.ClaimID}) || e.Owner != "" && e.Owner != activity.Actor(ctx) {
			return ClaimConflict
		}
		job := Dispatch{SessionID: d.SessionID, ID: e.ID, ClaimID: e.ClaimID}
		if d.Action == "claimManifest" && e.ClaimID == 0 {
			if err := claimJob(ctx, tx, job); err != nil {
				return err
			}
		} else if d.Action == "releaseManifest" && e.ClaimID != 0 {
			job.Action = "release"
			if err := checkClaim(ctx, tx, job); err != nil {
				return err
			}
		}
	}
	return nil
}
