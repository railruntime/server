package economy

import (
	"context"
	"errors"
	"slices"

	"github.com/railruntime/server/internal/activity"

	"github.com/jackc/pgx/v5"
)

// A car can have different capacities for commodities measured in different units.
type Capacity struct {
	CarID       string  `json:"carId"`
	CommodityID string  `json:"commodityId"`
	Capacity    float64 `json:"capacity"`
	Load        int     `json:"loadMinutes"`
	Unload      int     `json:"unloadMinutes"`
	Remove      bool    `json:"remove"`
}
type Order struct {
	DueIn       *int64 `json:"dueIn,omitempty"`
	LatePercent int    `json:"latePercent"`
	// Present only while an assigned empty car is away from its supplier.
	// An empty string means the crew must locate the car first.
	EmptyFrom   *string `json:"emptyFrom,omitempty"`
	Spot        string  `json:"spot"`
	Transloaded bool    `json:"transloaded"`
	ClaimID     int64   `json:"claimId"`
	Owner       string  `json:"owner"`
	ID          int64   `json:"id"`
	CarID       string  `json:"carId"`
	Cargo       string  `json:"cargo"`
	Supplier    string  `json:"supplier"`
	Customer    string  `json:"customer"`
	Pickup      string  `json:"pickup"`
	Dropoff     string  `json:"dropoff"`
	Stage       string  `json:"stage"`
	Remaining   int64   `json:"remaining"`
}
type Receipt struct {
	RailFee     *string `json:"railFee,omitempty"`
	RailCost    *string `json:"railCost,omitempty"`
	LateMinutes *int64  `json:"lateMinutes,omitempty"`
	Discount    string  `json:"discount"`
	ID          int64   `json:"id"`
	Car         string  `json:"car"`
	Cargo       string  `json:"cargo"`
	Origin      string  `json:"origin"`
	Destination string  `json:"destination"`
	Date        string  `json:"date"`
}
type Siding struct {
	LocationID string `json:"locationId"`
	Recorded   int    `json:"recorded"`
	Planned    int    `json:"planned"`
	Limit      int    `json:"limit"`
}

type Board struct {
	Sidings      []Siding    `json:"sidings"`
	Locals       []LocalPlan `json:"locals"`
	Links        []Link      `json:"links"`
	Trips        []Trip      `json:"trips"`
	TransferCost float64     `json:"transferCost"`
	Crew         []string    `json:"crew"`
	SessionID    int64       `json:"sessionId"`
	SessionName  string      `json:"sessionName"`
	Auto         bool        `json:"auto"`
	Capacities   []Capacity  `json:"capacities"`
	Orders       []Order     `json:"orders"`
	Receipts     []Receipt   `json:"receipts"`
}
type Dispatch struct {
	Spot            string        `json:"spot"`
	Manifest        []ManifestJob `json:"manifest,omitempty"`
	ConsistID       string        `json:"consistId,omitempty"`
	ConsistRevision int64         `json:"consistRevision,omitempty"`
	LinkID          string        `json:"linkId"`
	LinkRevision    int64         `json:"linkRevision"`
	CarID           string        `json:"carId"`
	SessionID       int64         `json:"sessionId"`
	ClaimID         int64         `json:"claimId"`
	Action          string        `json:"action"`
	ID              int64         `json:"id"`
}

func list[T any](ctx context.Context, tx pgx.Tx, query string, args ...any) ([]T, error) {
	r, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(r, pgx.RowToStructByPos[T])
}

func (s Store) Freight(ctx context.Context) (out Board, err error) {
	err = pgx.BeginTxFunc(ctx, s.DB, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		if e := tx.QueryRow(ctx, `SELECT auto_freight,coalesce(active_id,0),coalesce(o.name,''),
 ARRAY(SELECT username FROM operating_crew WHERE session_id=s.active_id ORDER BY username)
 FROM simulation CROSS JOIN operating_state s LEFT JOIN operating_session o ON o.id=s.active_id WHERE economy_id=$1`, s.id()).Scan(&out.Auto, &out.SessionID, &out.SessionName, &out.Crew); e != nil {
			if errors.Is(e, pgx.ErrNoRows) {
				return Invalid("Unknown economy.")
			}
			return e
		}
		var e error
		out.Sidings, e = list[Siding](ctx, tx, sidingUsage+` SELECT id,recorded,planned,car_limit FROM sidings ORDER BY id`, s.id())
		if e != nil {
			return e
		}
		out.Capacities, e = list[Capacity](ctx, tx, "SELECT car_id,commodity_id,capacity,load_minutes,unload_minutes,false FROM car_capacity ORDER BY car_id,commodity_id")
		if e != nil {
			return e
		}
		out.Orders, e = list[Order](ctx, tx, `SELECT f.contract_due-s.elapsed_minutes,f.late_percent,
 CASE WHEN f.stage='assigned' AND e.location_id IS DISTINCT FROM a.location_id THEN coalesce(e.location_id::text,'') END,
 f.spot,EXISTS(SELECT FROM transfer_trip WHERE order_id=f.id),coalesce(j.id,0),coalesce(j.actor,''),f.id,f.car_id,concat_ws(' ',trim_scale(f.amount),c.unit,c.name),a.name,b.name,a.location_id,b.location_id,f.stage,greatest(0,f.ready_at-s.elapsed_minutes)
 FROM freight f JOIN equipment e ON e.id=f.car_id LEFT JOIN switching_claim j ON j.order_id=f.id AND j.outcome='active' JOIN commodity c ON c.id=f.commodity_id JOIN industry a ON a.id=f.supplier JOIN industry b ON b.id=f.customer JOIN simulation s ON s.economy_id=f.economy_id WHERE f.economy_id=$1 AND f.car_id IS NOT NULL ORDER BY f.contract_due NULLS LAST,f.id`, s.id())
		if e != nil {
			return e
		}
		out.Receipts, e = list[Receipt](ctx, tx, `SELECT rail_fee::text,rail_cost::text,late_minutes,discount::text,id,car,cargo,origin,destination,to_char(delivered_at,'YYYY-MM-DD HH24:MI') FROM freight_receipt WHERE economy_id=$1 ORDER BY delivered_at DESC,id DESC LIMIT 50`, s.id())
		if e != nil {
			return e
		}
		out.Locals, e = list[LocalPlan](ctx, tx, "SELECT consist_id,revision,tasks FROM local_freight WHERE economy_id=$1 ORDER BY consist_id", s.id())
		if e != nil {
			return e
		}
		return s.trips(ctx, tx, &out)
	})
	return
}

// All reservation and stock mutations take the simulation lock first.
func (s Store) SetCapacity(ctx context.Context, p Capacity) error {
	if !p.Remove && (!amount(p.Capacity) || p.Capacity == 0 || p.Load < 0 || p.Unload < 0 || p.Load > 525600 || p.Unload > 525600) {
		return Invalid("Enter positive capacity and handling times from 0 to 525600 minutes.")
	}
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT economy_id FROM simulation ORDER BY economy_id FOR UPDATE"); err != nil {
			return err
		}
		var busy bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM freight WHERE car_id::text=$1)", p.CarID).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return Invalid("Finish or cancel this car’s assignment first.")
		}
		query := "DELETE FROM car_capacity WHERE car_id::text=$1 AND commodity_id::text=$2"
		args := []any{p.CarID, p.CommodityID}
		if !p.Remove {
			query = `INSERT INTO car_capacity(car_id,commodity_id,capacity,load_minutes,unload_minutes)
 SELECT e.id,c.id,$3,$4,$5 FROM equipment e JOIN commodity c USING(railroad_id)
 WHERE e.id::text=$1 AND c.id::text=$2 AND lower(e.kind) NOT IN ('locomotive','caboose','passenger car')
 ON CONFLICT(car_id,commodity_id) DO UPDATE SET capacity=excluded.capacity,load_minutes=excluded.load_minutes,unload_minutes=excluded.unload_minutes`
			args = append(args, p.Capacity, p.Load, p.Unload)
		}
		tag, err := tx.Exec(ctx, query, args...)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return Invalid("Choose an existing freight car and commodity.")
		}
		return nil
	})
}

// The board and both generators use the same conservative forecast. Count each
// recorded car once, then add orders whose car is elsewhere or still in transit.
// A loaded order no longer needs its pickup, but the car counts until it moves.
const sidingUsage = `WITH limited AS (
 SELECT l.id,l.car_limit FROM location l JOIN track_layout t ON t.id=l.layout_id
 WHERE t.economy_id=$1 AND l.car_limit>0
 ), calls AS (
 SELECT i.location_id,f.car_id FROM freight f JOIN industry i ON i.id=f.supplier
 WHERE f.economy_id=$1 AND f.stage IN ('assigned','loading')
 UNION ALL
 SELECT i.location_id,f.car_id FROM freight f JOIN industry i ON i.id=f.customer
 WHERE f.economy_id=$1
 ), spaces AS (
 SELECT e.location_id,true AS parked FROM equipment e
 WHERE e.location_id IS NOT NULL AND lower(e.kind)<>'locomotive'
 UNION ALL
 SELECT c.location_id,false FROM calls c LEFT JOIN equipment e ON e.id=c.car_id
 WHERE e.location_id IS DISTINCT FROM c.location_id
 ), sidings AS (
 SELECT l.id,l.car_limit,count(*) FILTER (WHERE s.parked) AS recorded,count(s.location_id) AS planned
 FROM limited l LEFT JOIN spaces s ON s.location_id=l.id GROUP BY l.id,l.car_limit
 )`

// Each pass reserves one car. Recompute both balances before choosing the next.
// Earliest contract first, then spotted cars, local cars, larger loads and stable IDs.
func generate(ctx context.Context, tx pgx.Tx, economyID string) (int, error) {
	count := 0
	for {
		tag, err := tx.Exec(ctx, sidingUsage+`, available AS (
 SELECT v.*,m.layout_id,v.quantity60/60 AS stock,`+orderDemand+` AS demand
 FROM inventory v JOIN industry_economy m USING(industry_id) JOIN simulation s ON s.economy_id=m.economy_id
 WHERE enabled AND m.economy_id=$1
 ), connected AS (
 SELECT a.layout_id AS origin,b.layout_id AS destination FROM transfer_link link
 JOIN location a ON a.id=link.origin JOIN location b ON b.id=link.destination WHERE link.economy_id=$1
 ), candidates AS (
 SELECT e.id AS car,p.commodity_id,p.industry_id AS supplier,d.industry_id AS customer,d.contract_due,d.late_percent,
 e.location_id=a.location_id AS spotted, home.layout_id=p.layout_id AS local_car,
 trunc(least(k.capacity,
 p.stock-coalesce((SELECT sum(amount) FROM freight WHERE supplier=p.industry_id AND commodity_id=p.commodity_id AND stage IN ('assigned','loading')),0),
 d.demand-coalesce((SELECT sum(amount) FROM freight WHERE customer=d.industry_id AND commodity_id=d.commodity_id),0)),3) AS qty
 FROM available p JOIN available d ON d.commodity_id=p.commodity_id AND d.industry_id<>p.industry_id
 JOIN industry a ON a.id=p.industry_id JOIN industry b ON b.id=d.industry_id
 JOIN car_capacity k ON k.commodity_id=p.commodity_id JOIN equipment e ON e.id=k.car_id
 LEFT JOIN location home ON home.id=e.location_id
 LEFT JOIN sidings src ON src.id=a.location_id
 LEFT JOIN sidings dst ON dst.id=b.location_id
 WHERE (src.id IS NULL OR src.planned<src.car_limit OR e.location_id=src.id)
 AND (dst.id IS NULL OR dst.planned<dst.car_limit)
 AND p.direction='produces' AND d.direction='consumes' AND d.demand>0 AND a.location_id<>b.location_id
 AND lower(e.kind) NOT IN ('locomotive','caboose','passenger car')
 AND (e.location_id IS NULL OR e.location_id IN (SELECT l.id FROM location l JOIN track_layout t ON t.id=l.layout_id WHERE t.economy_id=$1
 AND (l.layout_id=p.layout_id OR NOT EXISTS(SELECT FROM connected WHERE origin=p.layout_id AND destination=d.layout_id))))
 AND NOT e.out_of_service AND NOT EXISTS(SELECT FROM freight WHERE car_id=e.id)
 ) INSERT INTO freight(car_id,commodity_id,supplier,customer,amount,economy_id,contract_due,late_percent)
 SELECT car,commodity_id,supplier,customer,qty,$1,contract_due,late_percent FROM candidates WHERE qty>0
 ORDER BY contract_due NULLS LAST,spotted DESC NULLS LAST,local_car DESC NULLS LAST,qty DESC,car,commodity_id,supplier,customer LIMIT 1 ON CONFLICT(car_id) DO NOTHING`, economyID)
		if err != nil {
			return count, err
		}
		if tag.RowsAffected() == 0 {
			return count, nil
		}
		count++
	}
}

func (s Store) Dispatch(ctx context.Context, d Dispatch) (count int, err error) {
	err = activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var elapsed int64
		if e := tx.QueryRow(ctx, "SELECT elapsed_minutes FROM simulation WHERE economy_id=$1 FOR UPDATE", s.id()).Scan(&elapsed); e != nil {
			if errors.Is(e, pgx.ErrNoRows) {
				return Invalid("Unknown economy.")
			}
			return e
		}
		switch d.Action {
		case "claimManifest", "releaseManifest":
			return s.manifestClaims(ctx, tx, d)
		case "generate":
			var e error
			count, e = generate(ctx, tx, s.id())
			return e
		case "enable", "disable":
			_, e := tx.Exec(ctx, "UPDATE simulation SET auto_freight=$1 WHERE economy_id=$2", d.Action == "enable", s.id())
			return e
		}
		var active bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM freight WHERE id=$1 AND economy_id=$2)", d.ID, s.id()).Scan(&active); err != nil {
			return err
		}
		if !active {
			if d.Action == "claim" || d.ClaimID != 0 {
				return ClaimConflict
			}
			return Invalid("Choose an active order in this economy.")
		}
		if d.Action == "claim" {
			return claimJob(ctx, tx, d)
		}
		if err := checkClaim(ctx, tx, d); err != nil || d.Action == "release" {
			return err
		}
		switch d.Action {
		case "send":
			return s.sendCargo(ctx, tx, d)
		case "arrive":
			return s.arrive(ctx, tx, d)
		case "collect":
			return s.collect(ctx, tx, d)
		}
		var stage string
		var ready int64
		var pickup, dropoff bool
		e := tx.QueryRow(ctx, `SELECT f.stage,f.ready_at,coalesce(e.location_id=a.location_id,false),coalesce(e.location_id=b.location_id,false)
 FROM freight f JOIN equipment e ON e.id=f.car_id JOIN industry a ON a.id=f.supplier JOIN industry b ON b.id=f.customer
 WHERE f.id=$1 FOR UPDATE OF e,f`, d.ID).Scan(&stage, &ready, &pickup, &dropoff)
		if errors.Is(e, pgx.ErrNoRows) {
			return Invalid("Assignment no longer active. Refresh freight.")
		}
		if e != nil {
			return e
		}
		switch {
		case d.Action == "cancel" && (stage == "assigned" || stage == "loading"):
			_, e = tx.Exec(ctx, "DELETE FROM freight WHERE id=$1", d.ID)
		case d.Action == "load" && stage == "assigned" && pickup, d.Action == "unload" && stage == "loaded" && dropoff:
			return startHandling(ctx, tx, d, elapsed)
		case d.Action == "depart" && stage == "loading" && pickup && elapsed >= ready:
			if err := transfer(ctx, tx, d.ID, false); err != nil {
				return err
			}
			_, e = tx.Exec(ctx, "UPDATE freight SET stage='loaded',ready_at=0,spot='',spot_location=NULL WHERE id=$1", d.ID)
		case d.Action == "deliver" && stage == "unloading" && dropoff && elapsed >= ready:
			if err := transfer(ctx, tx, d.ID, true); err != nil {
				return err
			}
			if err := creditContract(ctx, tx, d.ID, elapsed); err != nil {
				return err
			}
			_, e = tx.Exec(ctx, `WITH done AS (DELETE FROM freight WHERE id=$1 RETURNING *)
 INSERT INTO freight_receipt(id,car,cargo,origin,destination,delivered_at,equipment_id,recorded_by,economy_id,supplier_id,customer_id,sale,production_cost,transfer_cost,late_minutes,discount,rail_fee,rail_cost)
 SELECT f.id,concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number),concat_ws(' ',trim_scale(f.amount),c.unit,c.name),a.name,b.name,s.simulated_at,e.id,$2,f.economy_id,
 f.supplier,f.customer,price.gross-price.discount,round(f.amount*v.unit_cost,2),coalesce(t.cost,0),
 CASE WHEN f.contract_due IS NOT NULL THEN greatest(0,s.elapsed_minutes-f.contract_due) END,price.discount,
 CASE WHEN s.rail_enabled THEN s.rail_fee END,CASE WHEN s.rail_enabled THEN s.rail_cost END
 FROM done f LEFT JOIN inventory v ON v.industry_id=f.supplier AND v.commodity_id=f.commodity_id AND v.direction='produces'
 LEFT JOIN transfer_trip t ON t.order_id=f.id JOIN equipment e ON e.id=f.car_id JOIN commodity c ON c.id=f.commodity_id
 JOIN industry a ON a.id=f.supplier JOIN industry b ON b.id=f.customer JOIN simulation s ON s.economy_id=f.economy_id
 CROSS JOIN LATERAL (SELECT round(f.amount*v.unit_price,2) AS gross,
 CASE WHEN s.elapsed_minutes>f.contract_due THEN round(round(f.amount*v.unit_price,2)*f.late_percent/100,2) ELSE 0.00 END AS discount) price`, d.ID, activity.Actor(ctx))
		default:
			return Invalid("Check the assignment stage, recorded location and remaining handling time.")
		}
		if e == nil && d.ClaimID != 0 {
			switch d.Action {
			case "cancel":
				return closeClaim(ctx, tx, d.ClaimID, "cancelled")
			case "deliver":
				return closeClaim(ctx, tx, d.ClaimID, "delivered")
			}
		}
		return e
	})
	return
}

func transfer(ctx context.Context, tx pgx.Tx, id int64, receive bool) error {
	tag, err := tx.Exec(ctx, `UPDATE inventory v SET quantity60=v.quantity60+f.amount*60*CASE WHEN $2 THEN 1 ELSE -1 END
 FROM freight f WHERE f.id=$1 AND v.commodity_id=f.commodity_id AND
 (($2 AND v.industry_id=f.customer AND v.direction='consumes' AND v.quantity60+f.amount*60<=v.capacity*60)
 OR (NOT $2 AND v.industry_id=f.supplier AND v.direction='produces' AND v.quantity60>=f.amount*60))`, id, receive)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return Invalid("Inventory cannot accommodate this transfer.")
	}
	_, err = tx.Exec(ctx, "UPDATE simulation SET revision=revision+1 WHERE economy_id=(SELECT economy_id FROM freight WHERE id=$1)", id)
	return err
}

// The caller holds the economy, order and equipment locks and has checked the car's location.
func startHandling(ctx context.Context, tx pgx.Tx, d Dispatch, elapsed int64) error {
	var location string
	var spots []string
	load := d.Action == "load"
	if load {
		// A crew explicitly chose an empty-only run. Starting loading now
		// would lock the car onto the train and strand the setout.
		var pending bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM local_freight p
 JOIN consist_member m ON m.consist_id=p.consist_id JOIN freight f ON f.car_id=m.equipment_id
 WHERE f.id=$1 AND p.tasks @> jsonb_build_array(jsonb_build_object('kind','setout','orderId',f.id)))`, d.ID).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return Invalid("Confirm the empty setout or remove it from the local switch list before loading.")
		}
	}
	if err := tx.QueryRow(ctx, `SELECT l.id,CASE WHEN $2 THEN load_spots ELSE unload_spots END
 FROM location l JOIN equipment e ON e.location_id=l.id JOIN freight f ON f.car_id=e.id
 WHERE f.id=$1 FOR UPDATE OF l`, d.ID, load).Scan(&location, &spots); err != nil {
		return err
	}
	if len(spots) > 0 || d.Spot != "" {
		if !slices.Contains(spots, d.Spot) {
			return Invalid("Choose a designated spot for this operation.")
		}
		var busy bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM freight WHERE spot_location=$1 AND spot=$2)", location, d.Spot).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return Invalid("That spot is busy. Choose another or finish handling the other car first.")
		}
	} else {
		location = ""
	}
	_, err := tx.Exec(ctx, `UPDATE freight f SET stage=CASE WHEN $3 THEN 'loading' ELSE 'unloading' END,
 ready_at=$2::bigint+CASE WHEN $3 THEN k.load_minutes ELSE k.unload_minutes END,
 spot=$4,spot_location=nullif($5,'')::uuid FROM car_capacity k
 WHERE f.id=$1 AND k.car_id=f.car_id AND k.commodity_id=f.commodity_id`, d.ID, elapsed, load, d.Spot, location)
	return err
}
