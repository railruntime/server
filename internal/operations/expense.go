// SPDX-License-Identifier: AGPL-3.0-only
package operations

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/finance"
)

type Expense struct {
	ID        int64  `json:"id"`
	EconomyID string `json:"economyId"`
	Label     string `json:"label"`
	Amount    string `json:"amount"`
	Actor     string `json:"actor"`
	VoidedBy  string `json:"voidedBy"`
}

var InvalidExpense = errors.New("Choose an enabled economy, a description up to 100 characters and a positive amount with at most two decimals.")

// The caller already holds the active session lock. Replaying a saved form
// with an old expense revision must never book the same charge twice.
func saveExpense(ctx context.Context, tx pgx.Tx, c Command, actor string) (string, error) {
	if c.ExpenseRevision == nil {
		return "", Conflict
	}
	tag, err := tx.Exec(ctx, "UPDATE operating_session SET expense_revision=expense_revision+1 WHERE id=$1 AND expense_revision=$2", c.ID, *c.ExpenseRevision)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() != 1 {
		return "", Conflict
	}
	var subject string
	if c.Action == "voidExpense" {
		err = tx.QueryRow(ctx, `UPDATE rail_expense SET voided_by=$3 WHERE session_id=$1 AND id=$2 AND voided_by IS NULL
 RETURNING label||' · '||amount::text`, c.ID, c.ExpenseID, actor).Scan(&subject)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", Conflict
		}
	} else {
		label := strings.TrimSpace(c.Name)
		if label == "" || utf8.RuneCountInString(label) > 100 || strings.ContainsRune(label, 0) || !finance.Valid(c.Amount) {
			return "", InvalidExpense
		}
		err = tx.QueryRow(ctx, `INSERT INTO rail_expense(session_id,economy_id,label,amount,actor)
 SELECT $1,economy_id,$3,$4::text::numeric,$5 FROM simulation
 WHERE economy_id=$2 AND rail_enabled AND $4::text::numeric>0 RETURNING label||' · '||amount::text`, c.ID, c.EconomyID, label, c.Amount, actor).Scan(&subject)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", InvalidExpense
		}
	}
	return subject, err
}
