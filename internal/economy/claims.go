package economy

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
)

var ClaimConflict = errors.New("This job or session changed. Review the switching list and try again.")

// Dispatch holds the simulation row through commit, serializing claims with
// freight transitions and session boundaries. Clients never choose an actor.
func claimJob(ctx context.Context, tx pgx.Tx, d Dispatch) error {
	if d.SessionID <= 0 || d.ClaimID != 0 {
		return ClaimConflict
	}
	actor := activity.Actor(ctx)
	var carID, label string
	err := tx.QueryRow(ctx, `SELECT e.id,concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number)
 FROM freight f JOIN equipment e ON e.id=f.car_id JOIN operating_state s ON s.active_id=$2
 WHERE f.id=$1 AND NOT e.out_of_service FOR UPDATE OF e`, d.ID, d.SessionID).Scan(&carID, &label)
	if errors.Is(err, pgx.ErrNoRows) {
		return ClaimConflict
	}
	if err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `INSERT INTO switching_claim(session_id,order_id,actor,car,origin,destination)
 SELECT $1,f.id,$2,$3,a.name,b.name FROM freight f
 JOIN industry a ON a.id=f.supplier JOIN industry b ON b.id=f.customer
 WHERE f.id=$4 ON CONFLICT DO NOTHING`, d.SessionID, actor, label, d.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ClaimConflict
	}
	if _, err = tx.Exec(ctx, "INSERT INTO operating_crew VALUES($1,$2) ON CONFLICT DO NOTHING", d.SessionID, actor); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO operating_equipment VALUES($1,$2,$3) ON CONFLICT DO NOTHING", d.SessionID, carID, label); err != nil {
		return err
	}
	return logClaim(ctx, tx, "Claimed", d.ID, actor)
}

func logClaim(ctx context.Context, tx pgx.Tx, verb string, id int64, owner string) error {
	_, err := tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Freight',$2,$3)", activity.Actor(ctx), verb, fmt.Sprintf("Order #%d · %s", id, owner))
	return err
}

func checkClaim(ctx context.Context, tx pgx.Tx, d Dispatch) error {
	var id int64
	var owner string
	err := tx.QueryRow(ctx, "SELECT id,actor FROM switching_claim WHERE order_id=$1 AND outcome='active'", d.ID).Scan(&id, &owner)
	if errors.Is(err, pgx.ErrNoRows) {
		if d.ClaimID != 0 || d.Action == "release" {
			return ClaimConflict
		}
		return nil
	}
	if err != nil {
		return err
	}
	actor := activity.Actor(ctx)
	if id != d.ClaimID || (actor != owner && !(actor == "admin" && d.Action == "release")) {
		return ClaimConflict
	}
	if d.Action == "release" {
		if err := closeClaim(ctx, tx, id, "released"); err != nil {
			return err
		}
		return logClaim(ctx, tx, "Released", d.ID, owner)
	}
	return nil
}

func closeClaim(ctx context.Context, tx pgx.Tx, id int64, outcome string) error {
	_, err := tx.Exec(ctx, "UPDATE switching_claim SET outcome=$2,closed_at=clock_timestamp() WHERE id=$1 AND outcome='active'", id, outcome)
	return err
}
