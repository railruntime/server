package layout

import (
	"context"
	"errors"
	"github.com/railruntime/server/internal/activity"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type Commodity struct {
	Unit     string `json:"unit"`
	ID       string `json:"id"`
	Name     string `json:"name"`
	Revision int64  `json:"revision"`
}

type Industry struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	LocationID string   `json:"locationId"`
	Produces   []string `json:"produces"`
	Consumes   []string `json:"consumes"`
	Revision   int64    `json:"revision"`
}

const industryQuery = `
 SELECT i.id,i.name,i.location_id,
 coalesce(array_agg(f.commodity_id::text ORDER BY f.commodity_id) FILTER (WHERE f.direction='produces'),'{}'),
 coalesce(array_agg(f.commodity_id::text ORDER BY f.commodity_id) FILTER (WHERE f.direction='consumes'),'{}'),
 i.revision
 FROM industry i LEFT JOIN industry_flow f ON f.industry_id=i.id
 GROUP BY i.id ORDER BY lower(i.name),i.id`

const staleCatalog = Conflict("This entry changed or was removed. Refresh before trying again.")

func catalogError(err error) error {
	var db *pgconn.PgError
	if errors.As(err, &db) {
		switch db.Code {
		case "23505":
			return Conflict("That commodity name or industry at this location already exists.")
		case "23503":
			if db.ConstraintName == "car_capacity_commodity_id_fkey" {
				return Conflict("Remove this commodity from car capacities first.")
			}
			if db.ConstraintName == "configured_flow" {
				return Conflict("Remove the inventory settings in Economy before removing this flow or industry.")
			}
			return Conflict("Remove this commodity from its industries before deleting it.")
		}
	}
	return check(err)
}

func (s Store) SaveCommodity(ctx context.Context, id string, c Commodity) (Commodity, error) {
	c.Name = strings.TrimSpace(c.Name)
	c.Unit = strings.TrimSpace(c.Unit)
	if !valid(c.Unit, 24) {
		return c, Invalid("Use up to 24 characters for the unit.")
	}
	if c.Unit == "" && id == "" {
		c.Unit = "units"
	}
	if c.Name == "" || !valid(c.Name, 80) {
		return c, Invalid("Enter a commodity name up to 80 characters.")
	}
	var err error
	if id == "" {
		err = activity.Row(ctx, s.DB, "INSERT INTO commodity(railroad_id,name,unit) SELECT id,$1,$2 FROM railroad RETURNING id,revision", c.Name, c.Unit).Scan(&c.ID, &c.Revision)
		if errors.Is(err, pgx.ErrNoRows) {
			return c, Conflict("Create a railroad first.")
		}
	} else {
		err = activity.Row(ctx, s.DB, `UPDATE commodity SET name=$2,unit=coalesce(nullif($4,''),unit),revision=revision+1
 WHERE id::text=$1 AND revision=$3 AND ($4='' OR unit=$4 OR (NOT EXISTS(SELECT FROM inventory WHERE commodity_id=commodity.id) AND NOT EXISTS(SELECT FROM car_capacity WHERE commodity_id=commodity.id)))
 RETURNING id,revision,unit`, id, c.Name, c.Revision, c.Unit).Scan(&c.ID, &c.Revision, &c.Unit)
		if errors.Is(err, pgx.ErrNoRows) {
			return c, Conflict("Refresh the catalog. Remove related inventory and car capacities before changing units.")
		}
	}
	return c, catalogError(err)
}

func (s Store) SaveIndustry(ctx context.Context, id string, i Industry) (Industry, error) {
	i.Name = strings.TrimSpace(i.Name)
	if i.Name == "" || !valid(i.Name, 80) || i.LocationID == "" {
		return i, Invalid("Enter an industry name up to 80 characters and select a location.")
	}
	if i.Produces == nil || i.Consumes == nil || len(i.Produces)+len(i.Consumes) == 0 {
		return i, Invalid("Provide both lists and select at least one commodity.")
	}
	err := activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT economy_id FROM simulation ORDER BY economy_id FOR UPDATE"); err != nil {
			return err
		}
		var location string
		if err := tx.QueryRow(ctx, "SELECT id FROM location WHERE id::text=$1 FOR KEY SHARE", i.LocationID).Scan(&location); err != nil {
			return err
		}
		if id == "" {
			if err := tx.QueryRow(ctx, "INSERT INTO industry(name,location_id) VALUES($1,$2) RETURNING id,revision", i.Name, location).Scan(&i.ID, &i.Revision); err != nil {
				return err
			}
		} else {
			var crossed bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM industry_economy m JOIN inventory v USING(industry_id)
 JOIN location l ON l.id::text=$2 JOIN track_layout t ON t.id=l.layout_id
 WHERE m.industry_id::text=$1 AND m.economy_id IS DISTINCT FROM t.economy_id)`, id, location).Scan(&crossed); err != nil {
				return err
			}
			if crossed {
				return Conflict("Remove configured stock before moving this industry between economies.")
			}
			var blocked bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM industry i JOIN freight f ON i.id IN (f.supplier,f.customer) WHERE i.id::text=$1 AND i.location_id::text<>$2)`, id, location).Scan(&blocked); err != nil {
				return err
			}
			if blocked {
				return Conflict("Finish active orders before changing the service point.")
			}
			err := tx.QueryRow(ctx, `UPDATE industry SET name=$1,location_id=$2,revision=revision+1
 WHERE id::text=$3 AND revision=$4 RETURNING id,revision`, i.Name, location, id, i.Revision).Scan(&i.ID, &i.Revision)
			if errors.Is(err, pgx.ErrNoRows) {
				return staleCatalog
			}
			if err != nil {
				return err
			}
			if _, err = tx.Exec(ctx, `DELETE FROM industry_flow WHERE industry_id=$1 AND NOT (
 (direction='produces' AND commodity_id::text=ANY($2::text[])) OR
 (direction='consumes' AND commodity_id::text=ANY($3::text[])))`, i.ID, i.Produces, i.Consumes); err != nil {
				return err
			}
		}
		for direction, ids := range map[string][]string{"produces": i.Produces, "consumes": i.Consumes} {
			var count int
			err := tx.QueryRow(ctx, `WITH added AS (
 INSERT INTO industry_flow(industry_id,commodity_id,direction)
 SELECT $1,id,$2 FROM commodity WHERE id::text=ANY($3::text[]) ON CONFLICT DO NOTHING)
 SELECT count(*) FROM commodity WHERE id::text=ANY($3::text[])`, i.ID, direction, ids).Scan(&count)
			if err != nil {
				return err
			}
			if count != len(ids) {
				return Invalid("Select existing commodities only once per list.")
			}
		}
		return nil
	})
	return i, catalogError(err)
}

func (s Store) DeleteCatalogEntry(ctx context.Context, id string, revision int64, industry bool) error {
	query := "DELETE FROM commodity WHERE id::text=$1 AND revision=$2"
	if industry {
		query = "DELETE FROM industry WHERE id::text=$1 AND revision=$2"
	}
	tag, err := activity.Exec(ctx, s.DB, query, id, revision)
	if err != nil {
		return catalogError(err)
	}
	if tag.RowsAffected() == 0 {
		return staleCatalog
	}
	return nil
}
