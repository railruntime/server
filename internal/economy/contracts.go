// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type ContractTerms struct {
	Quantity    float64 `json:"quantity"`
	Minutes     int     `json:"minutes"`
	LatePercent int     `json:"latePercent"`
}
type ContractStatus struct {
	ContractTerms
	Delivered float64 `json:"delivered"`
	DueIn     int64   `json:"dueIn"`
}

// Both the planner and supply chain subtract outstanding bookings from this
// gross request. A contract replaces threshold replenishment for that input.
const orderDemand = `CASE
 WHEN NOT v.enabled OR v.direction<>'consumes' THEN 0
 WHEN v.contract_due IS NOT NULL THEN CASE WHEN s.elapsed_minutes>=v.contract_due-v.contract_minutes
 THEN least(v.contract_amount-v.contract_filled,v.capacity-v.quantity60/60) ELSE 0 END
 WHEN v.quantity60<=v.threshold*60 THEN v.target-v.quantity60/60 ELSE 0 END`

// Configure has already locked the paused economy and checked for open orders.
func (s Store) configureContract(ctx context.Context, tx pgx.Tx, p Setting) error {
	if p.Direction != "consumes" {
		if p.Contract != nil {
			return Invalid("Only a consuming inventory can have a contract.")
		}
		return nil
	}
	if t := p.Contract; t != nil {
		if !amount(t.Quantity) || t.Minutes < 0 || t.Minutes > 525600 || t.LatePercent < 0 || t.LatePercent > 100 ||
			(t.Quantity == 0 && (t.Minutes != 0 || t.LatePercent != 0)) || (t.Quantity > 0 && t.Minutes == 0) {
			return Invalid("Set a positive quantity, 1–525600 simulated minutes and a whole late discount from 0 to 100 percent, or clear all terms.")
		}
		// Identical terms preserve the deadline and partial deliveries on stock edits.
		_, err := tx.Exec(ctx, `UPDATE inventory v SET contract_amount=$3,contract_minutes=$4,late_percent=$5,
 contract_filled=0,contract_due=CASE WHEN $4::integer>0 THEN s.elapsed_minutes+$4 END
 FROM simulation s WHERE s.economy_id=$6 AND v.industry_id::text=$1 AND v.commodity_id::text=$2
 AND v.direction='consumes' AND (contract_amount,contract_minutes,late_percent) IS DISTINCT FROM ($3,$4,$5)`,
			p.IndustryID, p.CommodityID, t.Quantity, t.Minutes, t.LatePercent, s.id())
		if err != nil {
			return err
		}
	}
	var invalid bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM inventory WHERE industry_id::text=$1 AND commodity_id::text=$2
 AND direction='consumes' AND contract_due IS NOT NULL AND (NOT enabled OR contract_amount>capacity))`, p.IndustryID, p.CommodityID).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return Invalid("Enable the inventory and keep the contract quantity within storage capacity, or clear the contract.")
	}
	return nil
}

// The final car closes a cycle. Early completion waits for the original
// boundary. A late cycle starts again on delivery without replaying missed runs.
func creditContract(ctx context.Context, tx pgx.Tx, id, elapsed int64) error {
	_, err := tx.Exec(ctx, `UPDATE inventory v SET
 contract_filled=CASE WHEN v.contract_filled+f.amount>=v.contract_amount THEN 0 ELSE v.contract_filled+f.amount END,
 contract_due=CASE WHEN v.contract_filled+f.amount>=v.contract_amount
 THEN greatest(v.contract_due,$2::bigint)+v.contract_minutes ELSE v.contract_due END
 FROM freight f WHERE f.id=$1 AND f.contract_due IS NOT NULL AND v.direction='consumes'
 AND v.industry_id=f.customer AND v.commodity_id=f.commodity_id`, id, elapsed)
	return err
}
