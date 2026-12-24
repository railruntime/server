// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
)

// Recipe replaces the selected flows at a single industry. Its existing hourly
// rates define the proportions. Two empty lists restore independent operation.
type Recipe struct {
	Revision   int64    `json:"revision"`
	IndustryID string   `json:"industryId"`
	Inputs     []string `json:"inputs"`
	Outputs    []string `json:"outputs"`
}

func (s Store) SetRecipe(ctx context.Context, r Recipe) error {
	if r.Inputs == nil || r.Outputs == nil || (len(r.Inputs) == 0) != (len(r.Outputs) == 0) {
		return Invalid("Select at least one input and output, or clear both lists.")
	}
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "UPDATE simulation SET revision=revision+1 WHERE NOT running AND revision=$1 AND economy_id=$2", r.Revision, s.id())
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return Conflict
		}
		var name string
		var inputs, outputs int
		err = tx.QueryRow(ctx, `SELECT i.name,
 count(*) FILTER(WHERE v.direction='consumes' AND v.commodity_id::text=ANY($3) AND v.rate>0),
 count(*) FILTER(WHERE v.direction='produces' AND v.commodity_id::text=ANY($4) AND v.rate>0)
 FROM industry_economy m JOIN industry i ON i.id=m.industry_id JOIN inventory v ON v.industry_id=i.id
 WHERE m.economy_id=$1 AND m.industry_id::text=$2 GROUP BY i.id`, s.id(), r.IndustryID, r.Inputs, r.Outputs).Scan(&name, &inputs, &outputs)
		if err == pgx.ErrNoRows || err == nil && (inputs != len(r.Inputs) || outputs != len(r.Outputs)) {
			return Invalid("Choose distinct configured inventories with positive rates at this industry.")
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE inventory SET linked=commodity_id::text=ANY(CASE WHEN direction='consumes' THEN $2::text[] ELSE $3::text[] END)
 WHERE industry_id::text=$1`, r.IndustryID, r.Inputs, r.Outputs)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Economy','Updated',$2)", activity.Actor(ctx), "Production recipe · "+name)
		return err
	})
}

// Used by the production forecast and the clock. Stock is measured in
// sixtieths, so dividing by the hourly rate gives whole operating minutes.
const flowMinutes = `CASE
 WHEN NOT v.enabled OR v.rate=0 THEN 0
 WHEN v.direction='consumes' THEN div(v.quantity60,v.rate)
 ELSE div(v.capacity*60-v.quantity60,v.rate) END`

// One shared number of whole operating minutes prevents partial consumption.
// div is exact for numeric operands, including long offline catch-up periods.
func (s Store) advanceInventory(ctx context.Context, tx pgx.Tx, minutes int64) error {
	_, err := tx.Exec(ctx, `WITH flows AS (
 SELECT v.*, CASE WHEN direction='produces' THEN rate ELSE -rate END AS delta
 FROM inventory v JOIN industry_economy m USING(industry_id) WHERE m.economy_id=$2
 ), runtime AS (
 SELECT industry_id,least($1::bigint,min(`+flowMinutes+`)) AS minutes,bool_and(enabled) AS enabled
 FROM flows v WHERE linked GROUP BY industry_id
 ), measured AS (
 INSERT INTO industry_runtime(economy_id,industry_id,enabled_minutes,productive_minutes)
 SELECT $2,industry_id,$1::bigint,minutes::bigint FROM runtime WHERE enabled
 ON CONFLICT (economy_id,industry_id) DO UPDATE SET
 enabled_minutes=industry_runtime.enabled_minutes+excluded.enabled_minutes,
 productive_minutes=industry_runtime.productive_minutes+excluded.productive_minutes
 )
 UPDATE inventory v SET quantity60=greatest(0,least(f.capacity*60,
 f.quantity60+f.delta*CASE WHEN f.linked THEN r.minutes ELSE $1::bigint END))
 FROM flows f LEFT JOIN runtime r USING(industry_id)
 WHERE (v.industry_id,v.commodity_id,v.direction)=(f.industry_id,f.commodity_id,f.direction)
 AND f.enabled AND (NOT f.linked OR r.minutes>0)`, minutes, s.id())
	return err
}
