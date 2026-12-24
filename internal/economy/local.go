// SPDX-License-Identifier: AGPL-3.0-only
package economy

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
)

type LocalTask struct {
	Kind     string `json:"kind"`
	Location string `json:"location"`
	CarID    string `json:"carId,omitempty"`
	OrderID  int64  `json:"orderId,omitempty"`
}
type LocalPlan struct {
	ConsistID string      `json:"consistId"`
	Revision  int64       `json:"revision"`
	Tasks     []LocalTask `json:"tasks"`
}
type LocalCommand struct {
	ConsistID       string `json:"consistId"`
	ConsistRevision int64  `json:"consistRevision"`
	Revision        int64  `json:"revision"`
	Action          string `json:"action"`
	Index           int    `json:"index"`
	CarID           string `json:"carId"`
	OrderID         int64  `json:"orderId"`
	Origin          string `json:"origin"`
	Destination     string `json:"destination"`
}

var LocalConflict = errors.New("The train, location or work changed. Review the switch list before continuing.")

// Serialize against both order transitions and lineup changes. Retain empty
// plans so a late request cannot reuse revision zero after a completed run.
func (s Store) Local(ctx context.Context, c LocalCommand) (changed bool, err error) {
	err = activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var network, here string
		// Match the freight planner's lock order, including cross-economy car allocation.
		if _, e := tx.Exec(ctx, "SELECT economy_id FROM simulation ORDER BY economy_id FOR UPDATE"); e != nil {
			return e
		}
		e := tx.QueryRow(ctx, `SELECT t.id,l.id FROM consist c JOIN consist_member m ON m.consist_id=c.id
 JOIN equipment e ON e.id=m.equipment_id JOIN location l ON e.location_id=l.id
 JOIN track_layout t ON t.id=l.layout_id
 WHERE c.id::text=$1 AND c.revision=$2 AND t.economy_id=$3 AND lower(e.kind)='locomotive'
 AND NOT e.out_of_service LIMIT 1 FOR UPDATE OF c`, c.ConsistID, c.ConsistRevision, s.id()).Scan(&network, &here)
		if errors.Is(e, pgx.ErrNoRows) {
			return LocalConflict
		}
		if e != nil {
			return e
		}
		if _, e = tx.Exec(ctx, "INSERT INTO local_freight(economy_id,consist_id) VALUES($1,$2) ON CONFLICT DO NOTHING", s.id(), c.ConsistID); e != nil {
			return e
		}
		var tasks []LocalTask
		e = tx.QueryRow(ctx, "SELECT tasks FROM local_freight WHERE economy_id=$1 AND consist_id=$2 AND revision=$3 FOR UPDATE", s.id(), c.ConsistID, c.Revision).Scan(&tasks)
		if errors.Is(e, pgx.ErrNoRows) {
			return LocalConflict
		}
		if e != nil {
			return e
		}
		switch c.Action {
		case "order", "empty", "visit", "supply":
			added, err := s.planTasks(ctx, tx, c, network)
			if err != nil {
				return err
			}
			if len(tasks)+len(added) > 128 {
				return Invalid("Finish or remove some work before adding more than 128 tasks.")
			}
			for _, task := range tasks {
				if task.CarID != "" && task.CarID == added[0].CarID {
					return Invalid("This car already has planned work.")
				}
			}
			tasks = append(tasks, added...)
		case "earlier", "later", "remove":
			i := c.Index
			if i < 0 || i >= len(tasks) {
				return LocalConflict
			}
			if c.Action == "remove" {
				car := tasks[i].CarID
				if car == "" {
					tasks = slices.Delete(tasks, i, i+1)
				} else {
					tasks = slices.DeleteFunc(tasks, func(t LocalTask) bool { return t.CarID == car })
				}
			} else {
				j := i - 1
				if c.Action == "later" {
					j = i + 1
				}
				if j < 0 || j >= len(tasks) || tasks[i].CarID != "" && tasks[i].CarID == tasks[j].CarID {
					return Invalid("Keep each car's work in sequence.")
				}
				tasks[i], tasks[j] = tasks[j], tasks[i]
			}
		case "complete":
			if len(tasks) == 0 || tasks[0].Location != here {
				return LocalConflict
			}
			changed, e = s.finishLocal(ctx, tx, c.ConsistID, tasks[0])
			if e != nil {
				return e
			}
			tasks = tasks[1:]
		default:
			return Invalid("Choose a switch list action.")
		}
		_, e = tx.Exec(ctx, "UPDATE local_freight SET tasks=$3,revision=revision+1 WHERE economy_id=$1 AND consist_id=$2", s.id(), c.ConsistID, tasks)
		return e
	})
	return
}

func (s Store) planTasks(ctx context.Context, tx pgx.Tx, c LocalCommand, network string) ([]LocalTask, error) {
	if c.Action == "empty" || c.Action == "visit" {
		c.OrderID = 0
		var ok bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM location WHERE id::text=$1 AND layout_id=$2)", c.Destination, network).Scan(&ok); err != nil {
			return nil, err
		}
		if !ok {
			return nil, Invalid("Select a stop on the train's current layout.")
		}
		if c.Action == "visit" {
			return []LocalTask{{Kind: "visit", Location: c.Destination}}, nil
		}
	}
	var car, place, train, stage, pickup, drop string
	err := tx.QueryRow(ctx, `SELECT e.id,l.id,coalesce(m.consist_id::text,''),coalesce(f.stage,''),coalesce(a.location_id::text,''),coalesce(b.location_id::text,'')
 FROM equipment e JOIN location l ON l.id=e.location_id
 LEFT JOIN consist_member m ON m.equipment_id=e.id LEFT JOIN freight f ON f.car_id=e.id
 LEFT JOIN industry a ON f.supplier=a.id LEFT JOIN industry b ON f.customer=b.id
 WHERE l.layout_id=$1 AND NOT e.out_of_service AND lower(e.kind) NOT IN ('locomotive','passenger car','caboose')
 AND (($2='empty' AND e.id::text=$3 AND f.id IS NULL)
 OR ($2='supply' AND f.id=$4 AND f.economy_id=$5 AND f.stage='assigned'
 AND l.id<>a.location_id AND EXISTS(SELECT FROM location WHERE id=a.location_id AND layout_id=$1))
 OR ($2='order' AND f.id=$4 AND f.economy_id=$5
 AND EXISTS(SELECT FROM location WHERE id=b.location_id AND layout_id=$1)
 AND (f.stage IN ('loaded','unloading') OR EXISTS(SELECT FROM location WHERE id=a.location_id AND layout_id=$1))))`, network, c.Action, c.CarID, c.OrderID, s.id()).Scan(&car, &place, &train, &stage, &pickup, &drop)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, Invalid("Choose an available local freight car or order on this layout.")
	}
	if err != nil {
		return nil, err
	}
	if train != "" && train != c.ConsistID {
		return nil, Invalid("This car belongs to another train.")
	}
	if c.Action == "supply" {
		if place != c.Origin {
			return nil, LocalConflict
		}
		var blocked bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM switching_claim WHERE order_id=$1 AND outcome='active' AND actor<>$2)`, c.OrderID, activity.Actor(ctx)).Scan(&blocked); err != nil {
			return nil, err
		}
		if blocked {
			return nil, LocalConflict
		}
	}
	// Serialize the choice of a train with other edits under the simulation lock.
	// Keep an empty leg and a through job from sending two trains for one car.
	if c.OrderID != 0 {
		var planned bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM local_freight p
 WHERE p.economy_id=$1 AND p.consist_id<>$2 AND p.tasks @> jsonb_build_array(jsonb_build_object('orderId',$3::bigint)))`,
			s.id(), c.ConsistID, c.OrderID).Scan(&planned); err != nil {
			return nil, err
		}
		if planned {
			return nil, Invalid("This order is already on another train's switch list.")
		}
	}
	var tasks []LocalTask
	add := func(kind, location string) {
		tasks = append(tasks, LocalTask{Kind: kind, Location: location, CarID: car, OrderID: c.OrderID})
	}
	if train == "" {
		add("pickup", place)
	}
	if c.Action == "supply" {
		add("setout", pickup)
	} else if c.Action == "empty" {
		if c.Destination == place && train == "" {
			return nil, Invalid("Choose a different destination for this empty car.")
		}
		add("setout", c.Destination)
	} else {
		if stage == "assigned" || stage == "loading" {
			add("load", pickup)
		}
		add("deliver", drop)
	}
	return tasks, nil
}

// Arrival alone never proves handling. Check the live order or its exact
// delivery receipt. Only explicit pickup and setout change membership.
func (s Store) finishLocal(ctx context.Context, tx pgx.Tx, id string, t LocalTask) (bool, error) {
	if t.Kind == "visit" {
		return false, nil
	}
	var train, owner, stage string
	var order int64
	var delivered bool
	err := tx.QueryRow(ctx, `SELECT coalesce(m.consist_id::text,''),coalesce(f.id,0),coalesce(f.stage,''),coalesce(j.actor,''),
 EXISTS(SELECT FROM freight_receipt WHERE id=$3 AND equipment_id=e.id AND economy_id=$4)
 FROM equipment e LEFT JOIN consist_member m ON m.equipment_id=e.id LEFT JOIN freight f ON f.car_id=e.id
 LEFT JOIN switching_claim j ON j.order_id=f.id AND j.outcome='active'
 WHERE e.id::text=$1 AND e.location_id::text=$2 AND NOT e.out_of_service FOR UPDATE OF e`, t.CarID, t.Location, t.OrderID, s.id()).Scan(&train, &order, &stage, &owner, &delivered)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, LocalConflict
	}
	if err != nil {
		return false, err
	}
	if t.Kind == "deliver" {
		if !delivered {
			return false, Invalid("Confirm delivery of this order before finishing this stop.")
		}
		return false, nil
	}
	if order != t.OrderID || owner != "" && owner != activity.Actor(ctx) {
		return false, LocalConflict
	}
	if t.Kind == "load" {
		if train != id || stage != "loaded" {
			return false, Invalid("Confirm the load on this train before finishing this stop.")
		}
		return false, nil
	}
	var blocked bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM consist_member m JOIN freight f ON m.equipment_id=f.car_id
 LEFT JOIN switching_claim j ON j.order_id=f.id AND j.outcome='active'
 WHERE m.consist_id=$1 AND (f.stage IN ('loading','unloading') OR j.actor<>$2))`, id, activity.Actor(ctx)).Scan(&blocked)
	if err != nil {
		return false, err
	}
	if blocked || stage == "loading" || stage == "unloading" {
		return false, Invalid("Finish handling and coordinate crew claims before switching cars.")
	}
	switch t.Kind {
	case "pickup":
		if train == id {
			return false, nil
		}
		if train != "" {
			return false, LocalConflict
		}
		tag, e := tx.Exec(ctx, `INSERT INTO consist_member(consist_id,equipment_id,ordinal)
 SELECT $1,$2,coalesce(max(ordinal),0)+1 FROM consist_member WHERE consist_id=$1 ON CONFLICT DO NOTHING`, id, t.CarID)
		if e != nil {
			return false, e
		}
		if tag.RowsAffected() != 1 {
			return false, LocalConflict
		}
	case "setout":
		if train != id || (order != 0 && stage != "assigned") {
			return false, LocalConflict
		}
		if _, err = tx.Exec(ctx, "DELETE FROM consist_member WHERE consist_id=$1 AND equipment_id=$2", id, t.CarID); err != nil {
			return false, err
		}
	default:
		return false, LocalConflict
	}
	_, err = tx.Exec(ctx, "UPDATE consist SET revision=revision+1,drive=drive-$2::text WHERE id=$1", id, t.CarID)
	return true, err
}
