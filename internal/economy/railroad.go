// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/finance"
)

type Rates struct {
	Revision int64  `json:"revision"`
	Enabled  bool   `json:"enabled"`
	Fee      string `json:"fee"`
	Cost     string `json:"cost"`
}
type Railroad struct {
	Fee    string         `json:"fee"`
	Cost   string         `json:"cost"`
	Totals finance.Totals `json:"totals"`
}

func (s Store) SetRates(ctx context.Context, in Rates) error {
	if !finance.Valid(in.Fee) || !finance.Valid(in.Cost) {
		return Invalid("Enter nonnegative credits with up to ten digits and two decimal places.")
	}
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var name string
		err := tx.QueryRow(ctx, `UPDATE simulation SET rail_enabled=$3,rail_fee=$4::text::numeric,rail_cost=$5::text::numeric,
 revision=revision+1 WHERE economy_id=$1 AND revision=$2 AND NOT running RETURNING name`,
			s.id(), in.Revision, in.Enabled, in.Fee, in.Cost).Scan(&name)
		if err == pgx.ErrNoRows {
			return Conflict
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Economy','Updated',$2)", activity.Actor(ctx), "Railroad rates · "+name)
		return err
	})
}
