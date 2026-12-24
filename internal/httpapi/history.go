// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/railruntime/server/internal/roster"
)

var forwarded = map[string]string{
	"stop": "Emergency stop forwarded", "claim": "Claim forwarded", "request": "Control request forwarded",
	"cancel": "Cancellation forwarded", "approve": "Approval forwarded", "decline": "Decline forwarded", "handoff": "Handoff forwarded",
}

type historyEvent struct {
	ids     []string
	At      time.Time `json:"at"`
	Source  string    `json:"source"`
	Actor   string    `json:"actor,omitempty"`
	Message string    `json:"message"`
}

func (s *Server) enqueueHistory(ids []string, source, actor, message string) {
	select {
	case s.history <- historyEvent{ids, time.Now(), source, actor, message}:
	default:
		s.historyDrops.Add(1)
	}
}

// StartHistory returns a bounded drain for shutdown after HTTP requests finish.
// The writer has its own lifetime so cancellation of a request cannot discard
// an already accepted action.
func (s *Server) StartHistory(db *pgxpool.Pool) func() {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			select {
			case <-ctx.Done():
				return
			case e := <-s.history:
				if n := s.historyDrops.Swap(0); n != 0 {
					log.Printf("locomotive history queue full, dropped %d events", n)
				}
				if e.ids == nil {
					return
				}
				save, stop := context.WithTimeout(ctx, time.Second)
				_, err := db.Exec(save, `INSERT INTO locomotive_event(equipment_id,observed,source,actor,message)
 SELECT unit::uuid,$2,$3,$4,$5 FROM unnest($1::text[]) AS unit`, e.ids, e.At, e.Source, e.Actor, e.Message)
				stop()
				if err != nil {
					log.Printf("locomotive history: %v", err)
				}
			}
		}
	}()
	return func() {
		defer cancel()
		timer := time.NewTimer(2 * time.Second)
		defer timer.Stop()
		select {
		case s.history <- historyEvent{}:
			select {
			case <-done:
				return
			case <-timer.C:
			}
		case <-timer.C:
		}
		log.Print("locomotive history shutdown timed out")
	}
}

func listHistory(store roster.Store, w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" {
		w.Header().Set("Allow", "GET")
		send(w, 405, "Use GET")
		return
	}
	var id pgtype.UUID
	if id.Scan(r.URL.Query().Get("id")) != nil || !id.Valid {
		send(w, 400, "Invalid locomotive ID.")
		return
	}
	rows, err := store.DB.Query(r.Context(), `
 WITH timeline AS (
 SELECT observed,source,actor,message,id FROM locomotive_event WHERE equipment_id=$1
 UNION ALL SELECT recorded_at,'Movement',recorded_by,coalesce(nullif(origin,''),'Unplaced') || ' → ' || coalesce(nullif(destination,''),'Unplaced'),seq FROM movement WHERE equipment_id=$1
 UNION ALL SELECT recorded_at,'Service',recorded_by,kind || CASE WHEN out_of_service THEN ' · Out of service' ELSE ' · In service' END,revision FROM service_record WHERE equipment_id=$1
 UNION ALL SELECT imported_at,'Commissioning',imported_by,'Simulation report imported',id FROM simulated_commissioning WHERE equipment_id=$1
 )
 SELECT observed,source,actor,message FROM timeline
 WHERE EXISTS (SELECT FROM equipment WHERE id=$1 AND kind='Locomotive')
 ORDER BY observed DESC,source,id DESC LIMIT 100`, id)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer rows.Close()
	events := []historyEvent{}
	for rows.Next() {
		var e historyEvent
		if err := rows.Scan(&e.At, &e.Source, &e.Actor, &e.Message); err != nil {
			result(w, 200, nil, err)
			return
		}
		events = append(events, e)
	}
	result(w, 200, events, rows.Err())
}
