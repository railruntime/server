// SPDX-License-Identifier: AGPL-3.0-only
// Package finance reports carrier earnings separately from industry accounting.
package finance

import (
	"context"
	"regexp"

	"github.com/jackc/pgx/v5"
)

// Parse no money through binary floating point, including browser input.
var money = regexp.MustCompile(`^[0-9]{1,10}(\.[0-9]{1,2})?$`)

func Valid(amount string) bool { return money.MatchString(amount) }

type Totals struct {
	EconomyID    string `json:"economyId"`
	Name         string `json:"name"`
	Enabled      bool   `json:"enabled"`
	Deliveries   int64  `json:"deliveries"`
	Revenue      string `json:"revenue"`
	DeliveryCost string `json:"deliveryCost"`
	Expenses     string `json:"expenses"`
	Profit       string `json:"profit"`
}

// A zero session includes all deliveries, including solo operations. Aggregate
// before joining the two sources so expenses never multiply freight revenue.
func Read(ctx context.Context, tx pgx.Tx, economy string, session int64) ([]Totals, error) {
	rows, err := tx.Query(ctx, `WITH freight_totals AS (
 SELECT economy_id,count(*) AS deliveries,sum(rail_fee) AS revenue,sum(rail_cost) AS costs
 FROM freight_receipt WHERE rail_fee IS NOT NULL AND ($1='' OR economy_id=$1)
 AND ($2::bigint=0 OR session_id=$2) GROUP BY economy_id
 ), expense_totals AS (
 SELECT economy_id,sum(amount) FILTER(WHERE voided_by IS NULL) AS expenses
 FROM rail_expense WHERE ($1='' OR economy_id=$1) AND ($2=0 OR session_id=$2) GROUP BY economy_id
 ), totals AS (
 SELECT s.economy_id,s.name,s.rail_enabled AND ($2=0 OR o.active_id IS NOT DISTINCT FROM $2) AS enabled,
 coalesce(f.deliveries,0) AS deliveries,coalesce(f.revenue,0.00) AS revenue,
 coalesce(f.costs,0.00) AS costs,coalesce(x.expenses,0.00) AS expenses
 FROM simulation s CROSS JOIN operating_state o
 LEFT JOIN freight_totals f ON f.economy_id=s.economy_id
 LEFT JOIN expense_totals x ON x.economy_id=s.economy_id
 WHERE ($1='' OR s.economy_id=$1) AND ($2=0 OR f.economy_id IS NOT NULL OR x.economy_id IS NOT NULL
 OR (s.rail_enabled AND o.active_id=$2))
 )
 SELECT economy_id,name,enabled,deliveries,revenue::text,costs::text,expenses::text,
 (revenue-costs-expenses)::text FROM totals ORDER BY name,economy_id`, economy, session)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Totals])
}
