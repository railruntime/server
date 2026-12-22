// Package economy advances simulated time independently of physical controls.
package economy

import (
	"context"
	"errors"
	"github.com/railruntime/server/internal/activity"
	"log"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct{ DB *pgxpool.Pool }
type Invalid string

func (e Invalid) Error() string { return string(e) }

var Conflict = errors.New("Simulation changed. Refresh and pause before editing.")

type Clock struct {
	Date       string `json:"date"`
	Running    bool   `json:"running"`
	Multiplier int    `json:"multiplier"`
	Offline    bool   `json:"offline"`
	Revision   int64  `json:"revision"`
}
type Stock struct {
	IndustryID  string  `json:"industryId"`
	CommodityID string  `json:"commodityId"`
	Direction   string  `json:"direction"`
	Industry    string  `json:"industry"`
	Commodity   string  `json:"commodity"`
	Unit        string  `json:"unit"`
	Location    string  `json:"location"`
	Configured  bool    `json:"configured"`
	Enabled     bool    `json:"enabled"`
	Capacity    float64 `json:"capacity"`
	Quantity    float64 `json:"quantity"`
	Rate        float64 `json:"rate"`
	Threshold   float64 `json:"threshold"`
	Target      float64 `json:"target"`
	Demand      float64 `json:"demand"`
}
type State struct {
	Clock  Clock   `json:"clock"`
	Stocks []Stock `json:"stocks"`
}
type Change struct {
	Revision   int64  `json:"revision"`
	Action     string `json:"action"`
	Minutes    int    `json:"minutes"`
	Multiplier int    `json:"multiplier"`
	Offline    bool   `json:"offline"`
	Date       string `json:"date"`
}
type Setting struct {
	Revision    int64    `json:"revision"`
	IndustryID  string   `json:"industryId"`
	CommodityID string   `json:"commodityId"`
	Direction   string   `json:"direction"`
	Enabled     bool     `json:"enabled"`
	Capacity    float64  `json:"capacity"`
	Quantity    *float64 `json:"quantity"`
	Rate        float64  `json:"rate"`
	Threshold   float64  `json:"threshold"`
	Target      float64  `json:"target"`
	Remove      bool     `json:"remove"`
}

func (s Store) Read(ctx context.Context) (out State, err error) {
	err = pgx.BeginTxFunc(ctx, s.DB, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		c := &out.Clock
		if err := tx.QueryRow(ctx, `SELECT to_char(simulated_at,'YYYY-MM-DD"T"HH24:MI'),running,multiplier,offline,revision FROM simulation`).Scan(&c.Date, &c.Running, &c.Multiplier, &c.Offline, &c.Revision); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT i.id,c.id,f.direction,i.name,c.name,c.unit,l.name,
 v.capacity IS NOT NULL,coalesce(v.enabled,false),coalesce(v.capacity,0),coalesce(v.quantity60/60,0),
 coalesce(v.rate,0),coalesce(v.threshold,0),coalesce(v.target,0),
 CASE WHEN f.direction='consumes' AND v.enabled AND v.quantity60<=v.threshold*60 THEN v.target-v.quantity60/60 ELSE 0 END
 FROM industry_flow f JOIN industry i ON i.id=f.industry_id JOIN location l ON l.id=i.location_id
 JOIN commodity c ON c.id=f.commodity_id LEFT JOIN inventory v USING(industry_id,commodity_id,direction)
 ORDER BY lower(i.name),lower(c.name),f.direction`)
		if err != nil {
			return err
		}
		out.Stocks, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Stock])
		return err
	})
	return
}

func amount(v float64) bool {
	return v >= 0 && v <= 1e9 && math.Abs(v*1000-math.Round(v*1000)) < 0.0001
}

func (s Store) Configure(ctx context.Context, p Setting) error {
	if !p.Remove {
		for _, n := range []float64{p.Capacity, p.Rate, p.Target, p.Threshold} {
			if !amount(n) {
				return Invalid("Use nonnegative amounts up to one billion with at most three decimal places.")
			}
		}
		if p.Capacity == 0 || p.Target > p.Capacity || p.Threshold > p.Target || p.Quantity != nil && (!amount(*p.Quantity) || *p.Quantity > p.Capacity) {
			return Invalid("Check capacity, stock and reorder limits.")
		}
	}
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "UPDATE simulation SET revision=revision+1 WHERE NOT running AND revision=$1", p.Revision)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return Conflict
		}
		var reserved bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM freight WHERE commodity_id::text=$1 AND
 ((supplier::text=$2 AND $3='produces') OR (customer::text=$2 AND $3='consumes')))`, p.CommodityID, p.IndustryID, p.Direction).Scan(&reserved); err != nil {
			return err
		}
		if reserved {
			return Invalid("Complete or cancel outstanding freight orders for this inventory first.")
		}
		if p.Remove {
			tag, err = tx.Exec(ctx, "DELETE FROM inventory WHERE industry_id::text=$1 AND commodity_id::text=$2 AND direction=$3", p.IndustryID, p.CommodityID, p.Direction)
		} else {
			tag, err = tx.Exec(ctx, `INSERT INTO inventory(industry_id,commodity_id,direction,enabled,capacity,quantity60,rate,threshold,target)
 SELECT f.industry_id,f.commodity_id,f.direction,$4,$5,coalesce($6::numeric*60,v.quantity60,0),$7,$8,$9
 FROM industry_flow f LEFT JOIN inventory v USING(industry_id,commodity_id,direction)
 WHERE f.industry_id::text=$1 AND f.commodity_id::text=$2 AND f.direction=$3
 AND coalesce($6::numeric*60,v.quantity60,0)<=$5::numeric*60
 ON CONFLICT(industry_id,commodity_id,direction) DO UPDATE SET enabled=excluded.enabled,capacity=excluded.capacity,
 quantity60=excluded.quantity60,rate=excluded.rate,threshold=excluded.threshold,target=excluded.target`,
				p.IndustryID, p.CommodityID, p.Direction, p.Enabled, p.Capacity, p.Quantity, p.Rate, p.Threshold, p.Target)
		}
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return Invalid("Check the industry link and capacity against current inventory.")
		}
		return nil
	})
}

// Tick holds the singleton row lock through both balance and clock updates.
// The wall anchor and fractional minute are committed together with stock.
func (s Store) Tick(ctx context.Context, cmd Change) error {
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var running, offline, autoFreight bool
		var revision, remainder int64
		var speed int
		var anchor, now time.Time
		err := tx.QueryRow(ctx, `SELECT running,offline,revision,multiplier,last_tick,remainder_us,auto_freight FROM simulation FOR UPDATE`).Scan(&running, &offline, &revision, &speed, &anchor, &remainder, &autoFreight)
		if err != nil {
			return err
		}
		if err = tx.QueryRow(ctx, "SELECT clock_timestamp()").Scan(&now); err != nil {
			return err
		}
		auto := cmd.Action == "tick" || cmd.Action == "startup"
		if !auto && cmd.Revision != revision {
			return Conflict
		}
		if auto && !running {
			return nil
		}
		if running && cmd.Action == "startup" && !offline {
			_, err = tx.Exec(ctx, "UPDATE simulation SET running=false,revision=revision+1")
			return err
		}
		var minutes int64
		if running {
			if now.Before(anchor) {
				now = anchor
			}
			elapsed := now.Sub(anchor).Microseconds()*int64(speed) + remainder
			minutes, remainder = elapsed/60000000, elapsed%60000000
		}
		switch cmd.Action {
		case "tick", "startup":
			if minutes == 0 {
				return nil
			}
		case "pause":
			running = false
		case "resume":
			running = true
		case "advance":
			if running || cmd.Minutes < 1 || cmd.Minutes > 525600 {
				return Invalid("Pause and choose 1–525600 simulated minutes.")
			}
			minutes = int64(cmd.Minutes)
		case "settings":
			if running || cmd.Multiplier < 1 || cmd.Multiplier > 1440 {
				return Invalid("Pause and choose an integer speed from 1 to 1440.")
			}
			speed, offline = cmd.Multiplier, cmd.Offline
			if cmd.Date != "" {
				t, e := time.Parse("2006-01-02T15:04", cmd.Date)
				if e != nil || t.Year() < 1 {
					return Invalid("Choose a valid simulation date and time.")
				}
				if _, err = tx.Exec(ctx, "UPDATE simulation SET simulated_at=$1", t); err != nil {
					return err
				}
				remainder = 0
			}
		default:
			return Invalid("Unknown clock action.")
		}
		if minutes > 0 {
			_, err = tx.Exec(ctx, `UPDATE inventory SET quantity60=greatest(0,least(capacity*60,
 quantity60+rate*$1::bigint*CASE WHEN direction='produces' THEN 1 ELSE -1 END)) WHERE enabled`, minutes)
			if err != nil {
				return err
			}
		}
		if minutes > 0 && autoFreight {
			if _, err = generate(ctx, tx); err != nil {
				return err
			}
		}
		if !auto {
			if _, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Economy',$2,$3)", activity.Actor(ctx), map[string]string{"settings": "Updated", "advance": "Advanced", "resume": "Resumed", "pause": "Paused"}[cmd.Action], "Simulation clock"); err != nil {
				return err
			}
			revision++
		}
		_, err = tx.Exec(ctx, `UPDATE simulation SET elapsed_minutes=elapsed_minutes+$1::bigint,simulated_at=simulated_at+$1::bigint*interval '1 minute',
 running=$2,offline=$3,multiplier=$4,last_tick=$5,remainder_us=$6,revision=$7`, minutes, running, offline, speed, now, remainder, revision)
		return err
	})
}

func (s Store) Run(ctx context.Context, changed func()) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			var due bool
			err := s.DB.QueryRow(ctx, "SELECT running AND extract(epoch FROM clock_timestamp()-last_tick)*multiplier+remainder_us/1000000.0>=60 FROM simulation").Scan(&due)
			if err == nil && due {
				err = s.Tick(ctx, Change{Action: "tick"})
				if err == nil {
					changed()
				}
			}
			if err != nil && ctx.Err() == nil {
				log.Printf("simulation: %v", err)
			}
		}
	}
}
