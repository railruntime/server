// Package economy advances simulated time independently of physical controls.
package economy

import (
	"context"
	"errors"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/finance"
	"log"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	DB        *pgxpool.Pool
	EconomyID string
}

func (s Store) id() string {
	if s.EconomyID == "" {
		return "main"
	}
	return s.EconomyID
}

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
type Runtime struct {
	IndustryID        string `json:"industryId"`
	EnabledMinutes    int64  `json:"enabledMinutes"`
	ProductiveMinutes int64  `json:"productiveMinutes"`
}
type Statement struct {
	Received      int64  `json:"received"`
	Sent          int64  `json:"sent"`
	ContractLoads int64  `json:"contractLoads"`
	LateLoads     int64  `json:"lateLoads"`
	WorstDelay    int64  `json:"worstDelay"`
	IndustryID    string `json:"industryId"`
	Industry      string `json:"industry"`
	Sales         string `json:"sales"`
	Production    string `json:"production"`
	Purchases     string `json:"purchases"`
	Transfers     string `json:"transfers"`
	Margin        string `json:"margin"`
}
type Shipment struct {
	DueIn       *int64  `json:"dueIn,omitempty"`
	OrderID     int64   `json:"orderId"`
	SupplierID  string  `json:"supplierId"`
	CustomerID  string  `json:"customerId"`
	CommodityID string  `json:"commodityId"`
	Amount      float64 `json:"amount"`
	Stage       string  `json:"stage"`
	Connection  string  `json:"connection"`
	Remaining   int64   `json:"remaining"`
}
type Stock struct {
	Contract        *ContractStatus `json:"contract,omitempty"`
	Site            string          `json:"site"`
	Layout          string          `json:"layout"`
	LocationID      string          `json:"locationId"`
	Available       float64         `json:"available"`
	Needed          float64         `json:"needed"`
	Linked          bool            `json:"linked"`
	FlowMinutes     int             `json:"flowMinutes"`
	SuppliedMinutes int             `json:"suppliedMinutes"`
	Blocked         bool            `json:"blocked"`
	UnitPrice       float64         `json:"unitPrice"`
	UnitCost        float64         `json:"unitCost"`
	IndustryID      string          `json:"industryId"`
	CommodityID     string          `json:"commodityId"`
	Direction       string          `json:"direction"`
	Industry        string          `json:"industry"`
	Commodity       string          `json:"commodity"`
	Unit            string          `json:"unit"`
	Location        string          `json:"location"`
	Configured      bool            `json:"configured"`
	Enabled         bool            `json:"enabled"`
	Capacity        float64         `json:"capacity"`
	Quantity        float64         `json:"quantity"`
	Rate            float64         `json:"rate"`
	Threshold       float64         `json:"threshold"`
	Target          float64         `json:"target"`
	Demand          float64         `json:"demand"`
}
type State struct {
	Runtime    []Runtime   `json:"runtime"`
	Railroad   Railroad    `json:"railroad"`
	Shipments  []Shipment  `json:"shipments"`
	Statements []Statement `json:"statements"`
	Clock      Clock       `json:"clock"`
	Stocks     []Stock     `json:"stocks"`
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
	Contract    *ContractTerms `json:"contract,omitempty"`
	UnitPrice   *float64       `json:"unitPrice"`
	UnitCost    *float64       `json:"unitCost"`
	Revision    int64          `json:"revision"`
	IndustryID  string         `json:"industryId"`
	CommodityID string         `json:"commodityId"`
	Direction   string         `json:"direction"`
	Enabled     bool           `json:"enabled"`
	Capacity    float64        `json:"capacity"`
	Quantity    *float64       `json:"quantity"`
	Rate        float64        `json:"rate"`
	Threshold   float64        `json:"threshold"`
	Target      float64        `json:"target"`
	Remove      bool           `json:"remove"`
}

func (s Store) Read(ctx context.Context) (out State, err error) {
	err = pgx.BeginTxFunc(ctx, s.DB, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		c := &out.Clock
		if err := tx.QueryRow(ctx, `SELECT rail_fee::text,rail_cost::text,to_char(simulated_at,'YYYY-MM-DD"T"HH24:MI'),running,multiplier,offline,revision FROM simulation WHERE economy_id=$1`, s.id()).Scan(&out.Railroad.Fee, &out.Railroad.Cost, &c.Date, &c.Running, &c.Multiplier, &c.Offline, &c.Revision); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return Invalid("Unknown economy.")
			}
			return err
		}
		totals, err := finance.Read(ctx, tx, s.id(), 0)
		if err != nil {
			return err
		}
		out.Railroad.Totals = totals[0]
		rows, err := tx.Query(ctx, `WITH reserved AS (
 SELECT supplier AS industry_id, commodity_id,'produces' AS direction,sum(amount) AS amount
 FROM freight WHERE economy_id=$1 AND stage IN ('assigned','loading') GROUP BY supplier,commodity_id
 UNION ALL
 SELECT customer,commodity_id,'consumes',sum(amount)
 FROM freight WHERE economy_id=$1 GROUP BY customer,commodity_id
 )
 SELECT CASE WHEN v.contract_due IS NOT NULL THEN jsonb_build_object('quantity',v.contract_amount,
 'minutes',v.contract_minutes,'latePercent',v.late_percent,'delivered',v.contract_filled,'dueIn',v.contract_due-s.elapsed_minutes) END,
 site.name,t.name,l.id,
 CASE WHEN v.enabled AND f.direction='produces' THEN greatest(0,trunc(v.quantity60/60-coalesce(r.amount,0),3)) ELSE 0 END,
 greatest(0,trunc((`+orderDemand+`)-coalesce(r.amount,0),3)),
 coalesce(v.linked,false),
 CASE WHEN v.linked THEN least(60,`+flowMinutes+`) ELSE 0 END,
 CASE WHEN v.linked AND v.enabled AND v.direction='consumes' AND v.rate>0
 THEN least(60,div(least(v.capacity*60,v.quantity60+coalesce(r.amount,0)*60),v.rate))
 WHEN v.linked THEN least(60,`+flowMinutes+`) ELSE 0 END,
 coalesce(v.linked AND (`+flowMinutes+`)=0,false),
 coalesce(v.unit_price,0),coalesce(v.unit_cost,0),i.id,c.id,f.direction,i.name,c.name,c.unit,l.name,
 v.capacity IS NOT NULL,coalesce(v.enabled,false),coalesce(v.capacity,0),coalesce(v.quantity60/60,0),
 coalesce(v.rate,0),coalesce(v.threshold,0),coalesce(v.target,0),
 `+orderDemand+`
 FROM industry_flow f JOIN industry i ON i.id=f.industry_id JOIN location l ON l.id=i.location_id
 JOIN commodity c ON c.id=f.commodity_id LEFT JOIN inventory v USING(industry_id,commodity_id,direction)
 LEFT JOIN reserved r USING(industry_id,commodity_id,direction)
 JOIN track_layout t ON t.id=l.layout_id JOIN site ON site.id=t.site_id JOIN simulation s ON s.economy_id=t.economy_id WHERE t.economy_id=$1 ORDER BY lower(i.name),lower(c.name),f.direction`, s.id())
		if err != nil {
			return err
		}
		out.Stocks, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Stock])
		if err != nil {
			return err
		}
		// Include carless transfers exactly once, in the same snapshot as reservations.
		out.Shipments, err = list[Shipment](ctx, tx, `SELECT f.contract_due-s.elapsed_minutes,f.id,f.supplier,f.customer,f.commodity_id,f.amount,
 CASE WHEN t.order_id IS NULL THEN f.stage WHEN t.arrived_at IS NOT NULL THEN 'pickup'
 WHEN t.due_minute<=s.elapsed_minutes THEN 'confirmation' ELSE 'transit' END,
 coalesce(t.link_name,''),greatest(0,coalesce(t.due_minute,f.ready_at)-s.elapsed_minutes)
 FROM freight f JOIN simulation s USING(economy_id)
 LEFT JOIN transfer_trip t ON t.order_id=f.id AND t.collected_at IS NULL
 WHERE f.economy_id=$1 ORDER BY f.id`, s.id())
		if err != nil {
			return err
		}
		out.Runtime, err = list[Runtime](ctx, tx, `SELECT industry_id,enabled_minutes,productive_minutes
 FROM industry_runtime WHERE economy_id=$1 ORDER BY industry_id`, s.id())
		if err != nil {
			return err
		}
		// Return exact decimal strings even when totals exceed JavaScript's safe integer range.
		out.Statements, err = list[Statement](ctx, tx, `WITH entries AS (
 SELECT false AS inbound,NULL::bigint AS delay,id,supplier_id AS industry,origin AS label,sale AS sales,production_cost AS production,0.00 AS purchases,0.00 AS transfers
 FROM freight_receipt WHERE economy_id=$1 AND supplier_id IS NOT NULL
 UNION ALL
 SELECT true,late_minutes,id,customer_id,destination,0.00,0.00,sale,transfer_cost
 FROM freight_receipt WHERE economy_id=$1 AND customer_id IS NOT NULL
 )
 SELECT count(*) FILTER (WHERE inbound),count(*) FILTER (WHERE NOT inbound),
 count(delay),count(*) FILTER (WHERE delay>0),coalesce(max(delay),0),
 entries.industry,coalesce(i.name,(array_agg(label ORDER BY entries.id DESC))[1]) AS name,
 sum(sales)::text,sum(production)::text,sum(purchases)::text,sum(transfers)::text,
 sum(sales-production-purchases-transfers)::text
 FROM entries LEFT JOIN industry i ON i.id=entries.industry
 GROUP BY entries.industry,i.name ORDER BY name,entries.industry`, s.id())
		return err
	})
	return
}

func amount(v float64) bool {
	return v >= 0 && v <= 1e9 && math.Abs(v*1000-math.Round(v*1000)) < 0.0001
}

func (s Store) Configure(ctx context.Context, p Setting) error {
	if !p.Remove {
		for _, v := range []*float64{p.UnitPrice, p.UnitCost} {
			if v != nil && (!amount(*v) || math.Abs(*v*100-math.Round(*v*100)) > 0.0001 || p.Direction != "produces" && *v != 0) {
				return Invalid("Enter a producer price and cost between zero and one billion with up to two decimals.")
			}
		}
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
		tag, err := tx.Exec(ctx, "UPDATE simulation SET revision=revision+1 WHERE NOT running AND revision=$1 AND economy_id=$2", p.Revision, s.id())
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return Conflict
		}
		var belongs bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM industry_economy WHERE industry_id::text=$1 AND economy_id=$2)", p.IndustryID, s.id()).Scan(&belongs); err != nil {
			return err
		}
		if !belongs {
			return Invalid("Choose an industry in this economy.")
		}
		if p.Remove || p.Rate == 0 {
			var linked bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM inventory WHERE industry_id::text=$1 AND commodity_id::text=$2 AND direction=$3 AND linked)`, p.IndustryID, p.CommodityID, p.Direction).Scan(&linked); err != nil {
				return err
			}
			if linked {
				return Invalid("Unlink this inventory from its production recipe before removing it or setting a zero rate.")
			}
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
			tag, err = tx.Exec(ctx, `INSERT INTO inventory(industry_id,commodity_id,direction,enabled,capacity,quantity60,rate,threshold,target,unit_price,unit_cost)
 SELECT f.industry_id,f.commodity_id,f.direction,$4,$5,coalesce($6::numeric*60,v.quantity60,0),$7,$8,$9,coalesce($10::numeric,v.unit_price,0),coalesce($11::numeric,v.unit_cost,0)
 FROM industry_flow f LEFT JOIN inventory v USING(industry_id,commodity_id,direction)
 WHERE f.industry_id::text=$1 AND f.commodity_id::text=$2 AND f.direction=$3
 AND coalesce($6::numeric*60,v.quantity60,0)<=$5::numeric*60
 ON CONFLICT(industry_id,commodity_id,direction) DO UPDATE SET enabled=excluded.enabled,capacity=excluded.capacity,
 quantity60=excluded.quantity60,rate=excluded.rate,threshold=excluded.threshold,target=excluded.target,unit_price=excluded.unit_price,unit_cost=excluded.unit_cost`,
				p.IndustryID, p.CommodityID, p.Direction, p.Enabled, p.Capacity, p.Quantity, p.Rate, p.Threshold, p.Target, p.UnitPrice, p.UnitCost)
		}
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return Invalid("Check the industry link and capacity against current inventory.")
		}
		if !p.Remove {
			return s.configureContract(ctx, tx, p)
		}
		return nil
	})
}

// Tick holds one economy row lock through both balance and clock updates.
// The wall anchor and fractional minute are committed together with stock.
func (s Store) Tick(ctx context.Context, cmd Change) error {
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var running, offline, autoFreight bool
		var revision, remainder int64
		var speed int
		var anchor, now time.Time
		err := tx.QueryRow(ctx, `SELECT running,offline,revision,multiplier,last_tick,remainder_us,auto_freight FROM simulation WHERE economy_id=$1 FOR UPDATE`, s.id()).Scan(&running, &offline, &revision, &speed, &anchor, &remainder, &autoFreight)
		if errors.Is(err, pgx.ErrNoRows) {
			return Invalid("Unknown economy.")
		}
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
			_, err = tx.Exec(ctx, "UPDATE simulation SET running=false,revision=revision+1 WHERE economy_id=$1", s.id())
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
				if _, err = tx.Exec(ctx, "UPDATE simulation SET simulated_at=$1 WHERE economy_id=$2", t, s.id()); err != nil {
					return err
				}
				remainder = 0
			}
		default:
			return Invalid("Unknown clock action.")
		}
		if minutes > 0 {
			err = s.advanceInventory(ctx, tx, minutes)
			if err != nil {
				return err
			}
		}
		// Use the scheduled arrival inside a large manual advance or offline catch-up.
		if minutes > 0 {
			_, err = tx.Exec(ctx, `UPDATE transfer_trip t SET arrived_at=s.simulated_at+(t.due_minute-s.elapsed_minutes)*interval '1 minute'
 FROM simulation s WHERE t.economy_id=$1 AND s.economy_id=t.economy_id AND t.automatic AND t.arrived_at IS NULL
 AND t.due_minute<=s.elapsed_minutes+$2`, s.id(), minutes)
			if err != nil {
				return err
			}
		}
		if !auto {
			if _, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) SELECT $1,'Economy',$2,'Simulation clock · '||name FROM simulation WHERE economy_id=$3", activity.Actor(ctx), map[string]string{"settings": "Updated", "advance": "Advanced", "resume": "Resumed", "pause": "Paused"}[cmd.Action], s.id()); err != nil {
				return err
			}
			revision++
		}
		_, err = tx.Exec(ctx, `UPDATE simulation SET elapsed_minutes=elapsed_minutes+$1::bigint,simulated_at=simulated_at+$1::bigint*interval '1 minute',
 running=$2,offline=$3,multiplier=$4,last_tick=$5,remainder_us=$6,revision=$7 WHERE economy_id=$8`, minutes, running, offline, speed, now, remainder, revision, s.id())
		if err == nil && minutes > 0 && autoFreight {
			_, err = generate(ctx, tx, s.id())
		}
		return err
	})
}

// AdvanceDue reads IDs before starting individual transactions so a slow or
// invalid economy cannot roll back progress in another.
func (s Store) AdvanceDue(ctx context.Context, startup bool, changed func()) error {
	rows, err := s.DB.Query(ctx, `SELECT economy_id FROM simulation WHERE running AND
 ($1 OR extract(epoch FROM clock_timestamp()-last_tick)*multiplier+remainder_us/1000000.0>=60) ORDER BY economy_id`, startup)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	action := "tick"
	if startup {
		action = "startup"
	}
	notify := false
	for _, id := range ids {
		s.EconomyID = id
		if e := s.Tick(ctx, Change{Action: action}); e != nil {
			err = errors.Join(err, e)
		} else {
			notify = true
		}
	}
	if notify && changed != nil {
		changed()
	}
	return err
}

func (s Store) Run(ctx context.Context, changed func()) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.AdvanceDue(ctx, false, changed); err != nil && ctx.Err() == nil {
				log.Printf("simulation: %v", err)
			}
		}
	}
}
