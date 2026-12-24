// Package activity scopes attribution to the transaction that changes the railroad.
package activity

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type actorKey struct{}

func WithActor(ctx context.Context, name string) context.Context {
	return context.WithValue(ctx, actorKey{}, name)
}
func Actor(ctx context.Context) string {
	name, _ := ctx.Value(actorKey{}).(string)
	if name == "" {
		return "@system"
	}
	return name
}

func SetActor(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "SELECT set_config('railruntime.actor',$1,true)", Actor(ctx))
	return err
}

// SET LOCAL semantics prevent a pooled connection carrying a username to its next user.
func Write(ctx context.Context, db *pgxpool.Pool, f func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if err := SetActor(ctx, tx); err != nil {
			return err
		}
		return f(tx)
	})
}

func Exec(ctx context.Context, db *pgxpool.Pool, sql string, args ...any) (tag pgconn.CommandTag, err error) {
	err = Write(ctx, db, func(tx pgx.Tx) error {
		var e error
		tag, e = tx.Exec(ctx, sql, args...)
		return e
	})
	return
}

type scanFunc func(...any) error

func (f scanFunc) Scan(dest ...any) error { return f(dest...) }

// Row commits a single RETURNING statement only after a successful Scan.
func Row(ctx context.Context, db *pgxpool.Pool, sql string, args ...any) pgx.Row {
	return scanFunc(func(dest ...any) error {
		return Write(ctx, db, func(tx pgx.Tx) error { return tx.QueryRow(ctx, sql, args...).Scan(dest...) })
	})
}

type Entry struct {
	Seq     int64     `json:"seq"`
	At      time.Time `json:"at"`
	Actor   string    `json:"actor"`
	Area    string    `json:"area"`
	Action  string    `json:"action"`
	Subject string    `json:"subject"`
}

func List(ctx context.Context, db *pgxpool.Pool, before int64, area, q string) ([]Entry, error) {
	rows, err := db.Query(ctx, `SELECT seq,at,actor,area,action,subject FROM activity
 WHERE ($1::bigint=0 OR seq<$1) AND ($2='' OR area=$2)
 AND ($3='' OR strpos(lower(actor||' '||action||' '||subject),lower($3))>0)
 ORDER BY seq DESC LIMIT 50`, before, area, q)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Entry])
}
