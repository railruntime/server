// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"
	"errors"
	"math"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/railruntime/server/internal/activity"
)

type Link struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Origin      string  `json:"origin"`
	Destination string  `json:"destination"`
	Minutes     int     `json:"minutes"`
	Capacity    int     `json:"capacity"`
	Cost        float64 `json:"cost"`
	Automatic   bool    `json:"automatic"`
	Revision    int64   `json:"revision"`
}
type Trip struct {
	DueIn        *int64  `json:"dueIn,omitempty"`
	OrderID      int64   `json:"orderId"`
	LinkID       string  `json:"linkId"`
	Name         string  `json:"name"`
	Origin       string  `json:"origin"`
	Destination  string  `json:"destination"`
	Cargo        string  `json:"cargo"`
	Customer     string  `json:"customer"`
	SourceCar    string  `json:"sourceCar"`
	ReceivingCar string  `json:"receivingCar"`
	Cost         float64 `json:"cost"`
	Automatic    bool    `json:"automatic"`
	Departed     string  `json:"departed"`
	Arrived      string  `json:"arrived"`
	Collected    string  `json:"collected"`
	Remaining    int64   `json:"remaining"`
	CommodityID  string  `json:"commodityId"`
	Amount       float64 `json:"amount"`
}

func (s Store) trips(ctx context.Context, tx pgx.Tx, out *Board) error {
	var err error
	out.Links, err = list[Link](ctx, tx, `SELECT id,name,origin,destination,minutes,capacity,cost,automatic,revision
 FROM transfer_link WHERE economy_id=$1 ORDER BY lower(name)`, s.id())
	if err != nil {
		return err
	}
	out.Trips, err = list[Trip](ctx, tx, `WITH recent AS (
 SELECT * FROM transfer_trip WHERE economy_id=$1 AND collected_at IS NOT NULL ORDER BY collected_at DESC,order_id DESC LIMIT 30
 ), manifests AS (
 SELECT * FROM transfer_trip WHERE economy_id=$1 AND collected_at IS NULL UNION ALL SELECT * FROM recent
 )
 SELECT f.contract_due-s.elapsed_minutes,t.order_id,coalesce(t.link_id::text,''),t.link_name,t.origin,t.destination,t.cargo,t.customer,t.source_car,coalesce(t.receiving_car,''),t.cost,t.automatic,
 to_char(t.departed_at,'YYYY-MM-DD HH24:MI'),coalesce(to_char(t.arrived_at,'YYYY-MM-DD HH24:MI'),''),coalesce(to_char(t.collected_at,'YYYY-MM-DD HH24:MI'),''),
 greatest(0,t.due_minute-s.elapsed_minutes),coalesce(f.commodity_id::text,''),coalesce(f.amount,0)
 FROM manifests t JOIN simulation s USING(economy_id) LEFT JOIN freight f ON f.id=t.order_id
 ORDER BY t.collected_at DESC NULLS FIRST,t.due_minute,t.order_id`, s.id())
	if err != nil {
		return err
	}
	return tx.QueryRow(ctx, "SELECT coalesce(sum(cost),0) FROM transfer_trip WHERE economy_id=$1", s.id()).Scan(&out.TransferCost)
}

func (s Store) SaveLink(ctx context.Context, id string, l Link, remove bool) (Link, error) {
	l.Name = strings.TrimSpace(l.Name)
	if !remove && (l.Name == "" || utf8.RuneCountInString(l.Name) > 80 || strings.IndexFunc(l.Name, unicode.IsControl) >= 0 ||
		l.Minutes < 1 || l.Minutes > 525600 || l.Capacity < 1 || l.Capacity > 10000 || l.Cost < 0 || l.Cost > 1e9 || math.Abs(l.Cost*100-math.Round(l.Cost*100)) > 0.0001) {
		return l, Invalid("Enter a name, 1–525600 travel minutes, 1–10000 slots and a nonnegative cost with up to two decimals.")
	}
	err := activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var clock string
		if err := tx.QueryRow(ctx, "SELECT economy_id FROM simulation WHERE economy_id=$1 FOR UPDATE", s.id()).Scan(&clock); err != nil {
			return err
		}
		if remove {
			return tx.QueryRow(ctx, `DELETE FROM transfer_link l WHERE l.economy_id=$1 AND l.id::text=$2 AND l.revision=$3
 AND NOT EXISTS(SELECT FROM transfer_trip WHERE link_id=l.id AND collected_at IS NULL) RETURNING id`, clock, id, l.Revision).Scan(&l.ID)
		}
		var row pgx.Row
		if id == "" {
			row = tx.QueryRow(ctx, `INSERT INTO transfer_link(economy_id,name,origin,destination,minutes,capacity,cost,automatic)
 SELECT $1,$2,a.id,b.id,$5,$6,$7,$8 FROM location a JOIN track_layout x ON x.id=a.layout_id
 CROSS JOIN location b JOIN track_layout y ON y.id=b.layout_id
 WHERE a.id::text=$3 AND b.id::text=$4 AND x.id<>y.id AND x.economy_id=$1 AND y.economy_id=$1
 RETURNING id,revision`, clock, l.Name, l.Origin, l.Destination, l.Minutes, l.Capacity, l.Cost, l.Automatic)
		} else {
			row = tx.QueryRow(ctx, `UPDATE transfer_link l SET name=$2,minutes=$5,capacity=$6,cost=$7,automatic=$8,revision=revision+1
 WHERE economy_id=$1 AND origin::text=$3 AND destination::text=$4 AND id::text=$9 AND revision=$10
 AND $6 >= (SELECT count(*) FROM transfer_trip WHERE link_id=l.id AND arrived_at IS NULL)
 RETURNING id,revision`, clock, l.Name, l.Origin, l.Destination, l.Minutes, l.Capacity, l.Cost, l.Automatic, id, l.Revision)
		}
		return row.Scan(&l.ID, &l.Revision)
	})
	var db *pgconn.PgError
	if errors.As(err, &db) && db.Code == "23505" {
		return l, Invalid("Choose a unique connection name in this economy.")
	}
	if errors.Is(err, pgx.ErrNoRows) {
		if id == "" {
			return l, Invalid("Choose terminals on different layouts in this economy.")
		}
		return l, Invalid("Refresh connections. Keep the same endpoints and enough slots for pending trips. Collect all cargo before removal.")
	}
	return l, err
}

// Departure releases the source car and its crew assignment. Keep the original
// order (and therefore its reserved demand) until the final customer unloads.
func (s Store) sendCargo(ctx context.Context, tx pgx.Tx, d Dispatch) error {
	tag, err := tx.Exec(ctx, `INSERT INTO transfer_trip(order_id,economy_id,link_id,link_name,origin,destination,cargo,customer,source_car,cost,automatic,departed_at,due_minute)
 SELECT f.id,f.economy_id,l.id,l.name,a.name,b.name,concat_ws(' ',trim_scale(f.amount),c.unit,c.name),i.name,
 concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number),l.cost,l.automatic,s.simulated_at,s.elapsed_minutes+l.minutes
 FROM freight f JOIN simulation s USING(economy_id)
 JOIN transfer_link l USING(economy_id) JOIN location a ON a.id=l.origin JOIN location b ON b.id=l.destination
 JOIN industry_economy src ON src.industry_id=f.supplier AND src.layout_id=a.layout_id
 JOIN industry_economy dst ON dst.industry_id=f.customer AND dst.layout_id=b.layout_id
 JOIN equipment e ON e.id=f.car_id JOIN industry i ON i.id=f.customer JOIN commodity c ON c.id=f.commodity_id
 WHERE f.id=$1 AND f.economy_id=$2 AND f.stage='loaded' AND l.id::text=$3 AND l.revision=$4
 AND e.id::text=$5 AND e.location_id=l.origin AND NOT e.out_of_service
 AND l.capacity>(SELECT count(*) FROM transfer_trip WHERE link_id=l.id AND arrived_at IS NULL)
 FOR UPDATE OF e,f ON CONFLICT DO NOTHING`, d.ID, s.id(), d.LinkID, d.LinkRevision, d.CarID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return Invalid("Check the loaded car, recorded departure terminal, available slots and connection settings.")
	}
	if _, err = tx.Exec(ctx, "UPDATE freight SET car_id=NULL WHERE id=$1", d.ID); err != nil {
		return err
	}
	if d.ClaimID != 0 {
		if err = closeClaim(ctx, tx, d.ClaimID, "released"); err != nil {
			return err
		}
	}
	return logClaim(ctx, tx, "Dispatched cargo", d.ID, activity.Actor(ctx))
}

func (s Store) arrive(ctx context.Context, tx pgx.Tx, d Dispatch) error {
	tag, err := tx.Exec(ctx, `UPDATE transfer_trip t SET arrived_at=s.simulated_at FROM simulation s
 WHERE t.order_id=$1 AND t.economy_id=$2 AND s.economy_id=t.economy_id AND t.arrived_at IS NULL
 AND NOT t.automatic AND t.due_minute<=s.elapsed_minutes`, d.ID, s.id())
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return Invalid("Only a due manual arrival can be confirmed.")
	}
	return logClaim(ctx, tx, "Confirmed arrival", d.ID, activity.Actor(ctx))
}

func (s Store) collect(ctx context.Context, tx pgx.Tx, d Dispatch) error {
	var car, label string
	err := tx.QueryRow(ctx, `SELECT e.id,concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number)
 FROM transfer_trip t JOIN transfer_link l ON l.id=t.link_id JOIN freight f ON f.id=t.order_id
 JOIN equipment e ON e.location_id=l.destination JOIN car_capacity k ON k.car_id=e.id AND k.commodity_id=f.commodity_id
 WHERE t.order_id=$1 AND t.economy_id=$2 AND t.arrived_at IS NOT NULL AND t.collected_at IS NULL AND f.car_id IS NULL
 AND e.id::text=$3 AND NOT e.out_of_service AND lower(e.kind) NOT IN ('locomotive','caboose','passenger car')
 AND k.capacity>=f.amount AND NOT EXISTS(SELECT FROM freight WHERE car_id=e.id) FOR UPDATE OF e,f`, d.ID, s.id(), d.CarID).Scan(&car, &label)
	if errors.Is(err, pgx.ErrNoRows) {
		return Invalid("Choose an available car with enough capacity recorded at the receiving terminal after arrival.")
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "UPDATE freight SET car_id=$1 WHERE id=$2", car, d.ID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE transfer_trip t SET receiving_car=$1,collected_at=s.simulated_at FROM simulation s
 WHERE t.order_id=$2 AND s.economy_id=t.economy_id`, label, d.ID)
	return err
}
