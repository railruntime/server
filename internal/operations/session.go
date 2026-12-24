// Package operations tracks a railroad-wide operating session independently of login sessions.
package operations

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/finance"
)

type Store struct{ DB *pgxpool.Pool }
type Command struct {
	EconomyID       string `json:"economyId"`
	Amount          string `json:"amount"`
	ExpenseRevision *int64 `json:"expenseRevision"`
	ExpenseID       int64  `json:"expenseId"`
	Action          string `json:"action"`
	ID              int64  `json:"id"`
	Name            string `json:"name"`
	Equipment       string `json:"equipmentId"`
}

var Conflict = errors.New("The active operating session changed. Refresh and try again.")
var Invalid = errors.New("Check the session name, action and selected equipment.")
var Missing = errors.New("Operating session not found.")

func (s Store) Change(ctx context.Context, c Command) (int64, error) {
	actor := activity.Actor(ctx)
	c.Name = strings.TrimSpace(c.Name)
	if c.Action == "start" && (c.ID != 0 || c.Name == "" || utf8.RuneCountInString(c.Name) > 100 || strings.ContainsRune(c.Name, 0)) {
		return 0, Invalid
	}
	err := activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		// Freight delivery takes these locks in the same order. Movement writes only need operating_state.
		if _, err := tx.Exec(ctx, "SELECT economy_id FROM simulation ORDER BY economy_id FOR SHARE"); err != nil {
			return err
		}
		var minutes int64
		if err := tx.QueryRow(ctx, "SELECT elapsed_minutes FROM simulation WHERE economy_id='main' FOR SHARE").Scan(&minutes); err != nil {
			return err
		}
		var active int64
		if err := tx.QueryRow(ctx, "SELECT coalesce(active_id,0) FROM operating_state FOR UPDATE").Scan(&active); err != nil {
			return err
		}
		if active != c.ID || (active == 0 && c.Action != "start") {
			return Conflict
		}
		var verb, subject string
		switch c.Action {
		case "start":
			verb = "Started"
			err := tx.QueryRow(ctx, `INSERT INTO operating_session(name,started_by,start_minutes)
 SELECT $1,$2,$3 FROM railroad RETURNING id,name`, c.Name, actor, minutes).Scan(&c.ID, &subject)
			if errors.Is(err, pgx.ErrNoRows) {
				return Invalid
			}
			if err != nil {
				return err
			}
			if _, err = tx.Exec(ctx, "UPDATE operating_state SET active_id=$1", c.ID); err != nil {
				return err
			}
		case "expense", "voidExpense":
			verb = "Recorded expense"
			if c.Action == "voidExpense" {
				verb = "Voided expense"
			}
			var err error
			subject, err = saveExpense(ctx, tx, c, actor)
			if err != nil {
				return err
			}
		case "end":
			verb = "Ended"
			if _, err := tx.Exec(ctx, "UPDATE switching_claim SET outcome='unfinished',closed_at=clock_timestamp() WHERE session_id=$1 AND outcome='active'", active); err != nil {
				return err
			}
			if err := tx.QueryRow(ctx, `UPDATE operating_session SET ended_by=$2,ended_at=clock_timestamp(),end_minutes=$3 WHERE id=$1 RETURNING name`, c.ID, actor, minutes).Scan(&subject); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, "UPDATE operating_state SET active_id=NULL"); err != nil {
				return err
			}
		case "join", "add":
			if err := tx.QueryRow(ctx, "SELECT name FROM operating_session WHERE id=$1", active).Scan(&subject); err != nil {
				return err
			}
			if c.Action == "add" {
				var label string
				err := tx.QueryRow(ctx, `INSERT INTO operating_equipment(session_id,equipment_id,label)
 SELECT $1,id,concat_ws(' ',kind,nullif(reporting_mark,''),road_number) FROM equipment WHERE id::text=$2 AND NOT out_of_service
 ON CONFLICT DO NOTHING RETURNING label`, active, c.Equipment).Scan(&label)
				if errors.Is(err, pgx.ErrNoRows) {
					return Invalid
				}
				if err != nil {
					return err
				}
				verb = "Added equipment"
				subject += " · " + label
			} else {
				verb = "Joined"
			}
		default:
			return Invalid
		}
		tag, err := tx.Exec(ctx, "INSERT INTO operating_crew VALUES($1,$2) ON CONFLICT DO NOTHING", c.ID, actor)
		if err != nil || c.Action == "join" && tag.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Sessions',$2,$3)", actor, verb, subject)
		return err
	})
	return c.ID, err
}

type Session struct {
	ID         int64      `json:"id"`
	Name       string     `json:"name"`
	Started    time.Time  `json:"started"`
	StartedBy  string     `json:"startedBy"`
	Ended      *time.Time `json:"ended"`
	EndedBy    string     `json:"endedBy"`
	Seconds    int64      `json:"seconds"`
	Minutes    int64      `json:"minutes"`
	Moves      int64      `json:"moves"`
	Deliveries int64      `json:"deliveries"`
}
type Item struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}
type Event struct {
	Action      string `json:"action"`
	Label       string `json:"label"`
	Origin      string `json:"origin"`
	Destination string `json:"destination"`
	Actor       string `json:"actor"`
}
type Job struct {
	OrderID     int64  `json:"orderId"`
	Actor       string `json:"actor"`
	Car         string `json:"car"`
	Origin      string `json:"origin"`
	Destination string `json:"destination"`
	Outcome     string `json:"outcome"`
}
type Report struct {
	Railroad        []finance.Totals `json:"railroad"`
	Expenses        []Expense        `json:"expenses"`
	ExpenseRevision int64            `json:"expenseRevision"`
	Jobs            []Job            `json:"jobs"`
	Session
	Crew      []string `json:"crew"`
	Equipment []Item   `json:"equipment"`
	Movements []Event  `json:"movements"`
	Receipts  []Event  `json:"receipts"`
}

const summary = `SELECT o.id,o.name,started_at,started_by,ended_at,coalesce(ended_by,''),
 greatest(0,floor(extract(epoch FROM coalesce(ended_at,now())-started_at))::bigint),
 coalesce(end_minutes,elapsed_minutes)-start_minutes,
 (SELECT count(*) FILTER(WHERE batch_id IS NULL)+count(DISTINCT batch_id) FROM movement WHERE session_id=o.id),
 (SELECT count(*) FROM freight_receipt WHERE session_id=o.id)
 FROM operating_session o JOIN simulation ON economy_id='main' `

func collect[T any](ctx context.Context, db interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, sql string, id int64) ([]T, error) {
	rows, err := db.Query(ctx, sql, id)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[T])
}
func (s Store) List(ctx context.Context, before int64) ([]Session, error) {
	return collect[Session](ctx, s.DB, summary+" WHERE ($1::bigint=0 OR o.id<$1) ORDER BY o.id DESC LIMIT 25", before)
}
func (s Store) Report(ctx context.Context, id int64) (out Report, err error) {
	err = pgx.BeginTxFunc(ctx, s.DB, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		sessions, e := collect[Session](ctx, tx, summary+" WHERE o.id=$1", id)
		if e != nil {
			return e
		}
		if len(sessions) == 0 {
			return Missing
		}
		out.Session = sessions[0]
		out.Railroad, e = finance.Read(ctx, tx, "", id)
		if e != nil {
			return e
		}
		if e = tx.QueryRow(ctx, "SELECT expense_revision FROM operating_session WHERE id=$1", id).Scan(&out.ExpenseRevision); e != nil {
			return e
		}
		out.Expenses, e = collect[Expense](ctx, tx, `SELECT id,economy_id,label,amount::text,actor,coalesce(voided_by,'') FROM rail_expense WHERE session_id=$1 ORDER BY id DESC`, id)
		if e != nil {
			return e
		}
		rows, e := tx.Query(ctx, "SELECT username FROM operating_crew WHERE session_id=$1 ORDER BY username", id)
		if e != nil {
			return e
		}
		out.Crew, e = pgx.CollectRows(rows, pgx.RowTo[string])
		if e != nil {
			return e
		}
		out.Equipment, e = collect[Item](ctx, tx, "SELECT equipment_id,label FROM operating_equipment WHERE session_id=$1 ORDER BY label,equipment_id", id)
		if e != nil {
			return e
		}
		out.Movements, e = collect[Event](ctx, tx, `SELECT 'Moved',CASE WHEN batch_id IS NULL THEN min(label) ELSE min(consist_name)||' ('||count(*)||')' END,
 origin,destination,recorded_by FROM movement WHERE session_id=$1
 GROUP BY batch_id,CASE WHEN batch_id IS NULL THEN seq END,origin,destination,recorded_by ORDER BY max(seq) DESC LIMIT 50`, id)
		if e != nil {
			return e
		}
		out.Jobs, e = collect[Job](ctx, tx, "SELECT order_id,actor,car,origin,destination,outcome FROM switching_claim WHERE session_id=$1 ORDER BY id", id)
		if e != nil {
			return e
		}
		out.Receipts, e = collect[Event](ctx, tx, `SELECT 'Delivered',car||' · '||cargo,origin,destination,recorded_by FROM freight_receipt WHERE session_id=$1 ORDER BY confirmed_at DESC,id DESC LIMIT 50`, id)
		return e
	})
	return
}
