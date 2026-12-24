package layout

import (
	"context"
	"errors"
	"github.com/railruntime/server/internal/activity"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type Drive struct {
	Reversed bool `json:"reversed"`
	Trim     int  `json:"trim"`
}
type Consist struct {
	ID       string           `json:"id"`
	Name     string           `json:"name"`
	Members  []string         `json:"members"`
	Revision int64            `json:"revision"`
	Drive    map[string]Drive `json:"drive,omitempty"`
}

type TrainMove struct {
	LocalRevision *int64  `json:"localRevision,omitempty"`
	EconomyID     string  `json:"economyId,omitempty"`
	Revision      int64   `json:"revision"`
	Destination   *string `json:"destination"`
	Note          string  `json:"note"`
}

const stale = Conflict("The consist changed or was disbanded. Refresh and try again.")

func (s Store) SaveConsist(ctx context.Context, id string, c Consist) (Consist, error) {
	c.Name = strings.TrimSpace(c.Name)
	if !valid(c.Name, 80) || c.Name == "" || len(c.Members) == 0 {
		return c, Invalid("Enter a name up to 80 characters and select at least one member.")
	}
	seen := make(map[string]bool)
	for _, member := range c.Members {
		if member == "" || seen[member] {
			return c, Invalid("Select each member once.")
		}
		seen[member] = true
	}
	for key, d := range c.Drive {
		if !seen[key] || d.Trim < -20 || d.Trim > 20 {
			return c, Invalid("Select a member and a speed trim from −20 to +20 percent.")
		}
	}
	if c.Drive == nil {
		c.Drive = map[string]Drive{}
	}
	err := activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		if id == "" {
			err := tx.QueryRow(ctx, "INSERT INTO consist(railroad_id,name,drive) SELECT id,$1,$2 FROM railroad RETURNING id,revision", c.Name, c.Drive).Scan(&c.ID, &c.Revision)
			if err != nil {
				return err
			}
		} else {
			err := tx.QueryRow(ctx, "UPDATE consist SET name=$2,drive=$4,revision=revision+1 WHERE id::text=$1 AND revision=$3 RETURNING id,revision", id, c.Name, c.Revision, c.Drive).Scan(&c.ID, &c.Revision)
			if errors.Is(err, pgx.ErrNoRows) {
				return stale
			}
			if err != nil {
				return err
			}

		}
		// Lock in a stable order before checking positions. Assembly never relocates equipment.
		var count, places int
		var unavailable bool
		err := tx.QueryRow(ctx, `SELECT count(*),count(DISTINCT coalesce(location_id::text,'')),
 coalesce(bool_or(out_of_service AND NOT EXISTS(SELECT FROM consist_member m WHERE m.equipment_id=locked.id AND m.consist_id=$2)),false)
 FROM (SELECT id,location_id,out_of_service FROM equipment WHERE id::text=ANY($1::text[]) ORDER BY id FOR UPDATE) locked`, c.Members, c.ID).Scan(&count, &places, &unavailable)
		if err != nil {
			return err
		}
		if count != len(c.Members) {
			return Missing
		}
		if unavailable {
			return Conflict("Out-of-service equipment cannot join a consist.")
		}
		if id != "" {
			if _, err = tx.Exec(ctx, "DELETE FROM consist_member WHERE consist_id=$1", id); err != nil {
				return err
			}
		}
		if places != 1 {
			return Conflict("Members must share a recorded location. Update individual positions first.")
		}
		_, err = tx.Exec(ctx, `INSERT INTO consist_member(consist_id,equipment_id,ordinal)
 SELECT $1,member::uuid,n FROM unnest($2::text[]) WITH ORDINALITY AS members(member,n)`, c.ID, c.Members)
		return err
	})
	var db *pgconn.PgError
	if errors.As(err, &db) && db.Code == "23505" {
		return c, Conflict("That name is taken or a member already belongs to another consist.")
	}
	return c, check(err)
}

func (s Store) Disband(ctx context.Context, id string, revision int64) error {
	tag, err := activity.Exec(ctx, s.DB, "DELETE FROM consist WHERE id::text=$1 AND revision=$2", id, revision)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return stale
	}
	return nil
}

func (s Store) MoveConsist(ctx context.Context, id string, in TrainMove, actor string) error {
	in.Note = strings.TrimSpace(in.Note)
	if in.Destination == nil || !valid(in.Note, 500) {
		return Invalid("Select a destination and keep notes within 500 characters.")
	}
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var name string
		err := tx.QueryRow(ctx, `UPDATE consist SET revision=revision+1 WHERE id::text=$1 AND revision=$2 RETURNING name`, id, in.Revision).Scan(&name)
		if errors.Is(err, pgx.ErrNoRows) {
			return stale
		}
		if err != nil {
			return err
		}
		// Local edits also lock the consist, so the next stop cannot change
		// between this check and the movement journal write.
		if in.LocalRevision != nil {
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM local_freight p
 JOIN location dest ON dest.id::text=p.tasks->0->>'location'
 JOIN track_layout l ON l.id=dest.layout_id AND l.economy_id=p.economy_id
 JOIN consist_member m ON m.consist_id=p.consist_id
 JOIN equipment e ON e.id=m.equipment_id
 JOIN location origin ON origin.id=e.location_id AND origin.layout_id=dest.layout_id
 WHERE p.consist_id::text=$1 AND p.economy_id=$2 AND p.revision=$3 AND dest.id::text=$4)`,
				id, in.EconomyID, *in.LocalRevision, *in.Destination).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return Conflict("Switch list changed. Review the next stop before recording arrival.")
			}
		}
		dest := "Unknown"
		if *in.Destination != "" {
			err = tx.QueryRow(ctx, "SELECT name FROM location WHERE id::text=$1 FOR SHARE", *in.Destination).Scan(&dest)
			if err != nil {
				return check(err)
			}
		}
		// One batch and timestamp link the individual observations even after disbanding.
		tag, err := tx.Exec(ctx, `WITH previous AS MATERIALIZED (
 SELECT e.id,concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number) AS label,
 coalesce(l.name,'Unknown') AS origin,coalesce(e.location_id::text,'') AS current
 FROM consist_member m JOIN equipment e ON e.id=m.equipment_id
 LEFT JOIN location l ON l.id=e.location_id WHERE m.consist_id::text=$1 FOR UPDATE OF e
 ), moved AS (
 UPDATE equipment e SET location_id=nullif($2,'')::uuid,revision=revision+1 FROM previous p
 WHERE e.id=p.id AND NOT EXISTS(SELECT FROM previous WHERE current=$2)
 RETURNING p.label,p.origin,e.id
 ), batch AS MATERIALIZED (SELECT gen_random_uuid() AS id)
 INSERT INTO movement(equipment_id,label,origin,destination,note,consist_name,batch_id,recorded_at,recorded_by)
 SELECT moved.id,label,origin,$3,$4,$5,batch.id,statement_timestamp(),$6 FROM moved CROSS JOIN batch`, id, *in.Destination, dest, in.Note, name, actor)
		if err != nil {
			return check(err)
		}
		if tag.RowsAffected() == 0 {
			return Invalid("Choose a different location.")
		}
		return nil
	})
}
