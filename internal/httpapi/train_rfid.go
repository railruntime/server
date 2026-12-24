// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"context"
	"errors"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
)

type trainObservation struct {
	layoutID, checkpoint, route, actor string
	members                            []string
	at                                 time.Time
	reverse                            bool
}

// Freeze membership at placement. Cab identity comes from the authenticated
// binding, never from a test-train selection sent alongside a cab command.
func (s *Server) bindReaders(ctx context.Context, store layout.Store, in *layout.TrainInput) error {
	group := in.RFIDConsist
	revision := in.RFIDRevision
	var members []string
	if in.Cab != nil {
		if group != "" || revision != 0 {
			return layout.Invalid("A cab uses its own equipment.")
		}
		if id, ok := strings.CutPrefix(in.Cab.ID, "consist:"); ok {
			group = id
		} else {
			members = slices.Clone(in.Cab.Units)
		}
	} else if (group == "") != (revision == 0) || revision < 0 {
		return layout.Invalid("Select a current RFID consist revision.")
	}
	if group != "" {
		err := store.DB.QueryRow(ctx, `SELECT array_agg(m.equipment_id::text ORDER BY m.ordinal)
 FROM consist c JOIN consist_member m ON m.consist_id=c.id
 WHERE c.id::text=$1 AND ($2::bigint=0 OR c.revision=$2) GROUP BY c.id`, group, revision).Scan(&members)
		if errors.Is(err, pgx.ErrNoRows) {
			return layout.Conflict("Consist changed. Refresh before starting the train.")
		}
		if err != nil {
			return err
		}
	}
	actor, route, layoutID := activity.Actor(ctx), in.Route, store.LayoutID
	in.Observe = func(checkpoint string, at time.Time, reverse bool) {
		select {
		case s.observations <- trainObservation{
			layoutID: layoutID, checkpoint: checkpoint, route: route, actor: actor,
			members: members, at: at, reverse: reverse,
		}:
		default:
			s.observationDrops.Add(1)
		}
	}
	return nil
}

// Never perform database work while holding detector or throttle locks.
func (s *Server) RunReader(ctx context.Context, store roster.Store) {
	for {
		select {
		case <-ctx.Done():
			return
		case event := <-s.observations:
			if dropped := s.observationDrops.Swap(0); dropped > 0 {
				log.Printf("RFID simulation queue full, dropped %d windows", dropped)
			}
			save, cancel := context.WithTimeout(ctx, 2*time.Second)
			created, err := recordObservation(save, store, event)
			cancel()
			if err != nil {
				log.Printf("RFID simulation %s: %v", event.checkpoint, err)
			}
			if created {
				s.publish("rfid")
			}
		}
	}
}

func recordObservation(ctx context.Context, store roster.Store, event trainObservation) (bool, error) {
	at := event.at.UTC().Truncate(time.Millisecond)
	p := rfidPassage{Format: "railruntime.rfid.sim.v1", Checkpoint: event.checkpoint, Observed: at.Format("2006-01-02T15:04:05.000Z")}
	err := store.DB.QueryRow(ctx, `SELECT gen_random_uuid()::text,c.reader,
 ARRAY(SELECT a.tag FROM unnest($3::text[]) WITH ORDINALITY m(id,n)
 JOIN rfid_assignment a ON a.equipment_id=m.id::uuid
 WHERE a.assigned_at<=$4 AND (a.ended_at IS NULL OR a.ended_at>$4)
 ORDER BY m.n)
 FROM rfid_checkpoint c JOIN location l ON l.id=c.location_id
 WHERE c.id=$1 AND l.layout_id=$2`, event.checkpoint, event.layoutID, event.members, at).Scan(&p.ID, &p.Reader, &p.Reads)
	if err != nil {
		return false, err
	}
	if event.reverse {
		slices.Reverse(p.Reads)
	}
	if len(p.Reads) > 128 {
		log.Printf("RFID simulation %s: retaining first 128 of %d reads", event.checkpoint, len(p.Reads))
		p.Reads = p.Reads[:128]
	}
	return savePassage(activity.WithActor(ctx, event.actor), store, p, event.route)
}
