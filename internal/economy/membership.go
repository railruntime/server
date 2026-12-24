// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/railruntime/server/internal/activity"
)

type Definition struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Revision int64  `json:"revision"`
}

func (s Store) Save(ctx context.Context, id string, d Definition) (Definition, error) {
	d.Name = strings.TrimSpace(d.Name)
	if d.Name == "" || utf8.RuneCountInString(d.Name) > 80 || strings.IndexFunc(d.Name, unicode.IsControl) >= 0 {
		return d, Invalid("Enter an economy name up to 80 characters.")
	}
	err := activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var row pgx.Row
		verb := "Created"
		if id == "" {
			row = tx.QueryRow(ctx, "INSERT INTO simulation(economy_id,name) VALUES(gen_random_uuid()::text,$1) RETURNING economy_id,name_revision", d.Name)
		} else {
			verb = "Renamed"
			row = tx.QueryRow(ctx, "UPDATE simulation SET name=$1,name_revision=name_revision+1 WHERE economy_id=$2 AND name_revision=$3 RETURNING economy_id,name_revision", d.Name, id, d.Revision)
		}
		err := row.Scan(&d.ID, &d.Revision)
		var db *pgconn.PgError
		if errors.As(err, &db) && db.Code == "23505" {
			return Invalid("That economy name is already in use.")
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return Conflict
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Economy',$2,$3)", activity.Actor(ctx), verb, d.Name)
		return err
	})
	return d, err
}

type Membership struct {
	EconomyID *string `json:"economyId"`
	Revision  int64   `json:"revision"`
}

// Inventory follows its industry. Keep both clocks paused while changing which
// clock advances that stock. Existing handling deadlines cannot change clocks.
func (s Store) Assign(ctx context.Context, layoutID string, m Membership) error {
	if m.EconomyID == nil {
		return Invalid("Choose an economy or an empty ID to disconnect.")
	}
	next := *m.EconomyID
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var old string
		err := tx.QueryRow(ctx, `SELECT coalesce(economy_id,'') FROM track_layout WHERE id=$1 AND revision=$2 FOR UPDATE`, layoutID, m.Revision).Scan(&old)
		if errors.Is(err, pgx.ErrNoRows) {
			return Conflict
		}
		if err != nil || next == old {
			return err
		}
		ids := []string{old, next}
		rows, err := tx.Query(ctx, "SELECT economy_id,running FROM simulation WHERE economy_id=ANY($1) ORDER BY economy_id FOR UPDATE", ids)
		if err != nil {
			return err
		}
		defer rows.Close()
		found := next == ""
		for rows.Next() {
			var id string
			var running bool
			if err := rows.Scan(&id, &running); err != nil {
				return err
			}
			if running {
				return Invalid("Pause the current and destination economies before changing membership.")
			}
			if id == next {
				found = true
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if !found {
			return Invalid("Choose an existing economy.")
		}
		var busy bool
		err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM freight f LEFT JOIN equipment e ON e.id=f.car_id
 WHERE EXISTS(SELECT FROM industry_economy i WHERE i.layout_id=$1 AND i.industry_id IN (f.supplier,f.customer))
 OR EXISTS(SELECT FROM location l WHERE l.id=e.location_id AND l.layout_id=$1))`, layoutID).Scan(&busy)
		if err != nil {
			return err
		}
		if busy {
			return Invalid("Complete or cancel the active freight on this layout first.")
		}
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM transfer_link t JOIN location l ON l.id IN (t.origin,t.destination) WHERE l.layout_id=$1)`, layoutID).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return Invalid("Remove this layout’s transfer connections before changing economies.")
		}
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM industry_economy i JOIN inventory v USING(industry_id) WHERE i.layout_id=$1 AND v.contract_due IS NOT NULL)`, layoutID).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return Invalid("End customer contracts before moving this layout to another economy.")
		}
		if _, err = tx.Exec(ctx, "UPDATE track_layout SET economy_id=nullif($1,''),revision=revision+1 WHERE id=$2", next, layoutID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE simulation SET revision=revision+1 WHERE economy_id=ANY($1)", ids)
		return err
	})
}
