package httpapi

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

func (s *Server) RunThrottle(ctx context.Context) {
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if s.simulator.Tick() {
				s.publish("throttle")
			}
		}
	}
}

func (s *Server) throttleRequest(db roster.Store, w http.ResponseWriter, r *http.Request, login session) {
	w.Header().Set("Cache-Control", "no-store")
	id := r.URL.Query().Get("id")
	tab := r.Header.Get("X-RailRuntime-Controller")
	var cmd *throttle.Command
	switch r.Method {
	case "GET":
	case "POST":
		cmd = new(throttle.Command)
		if !decode(w, r, cmd) {
			return
		}
		if cmd.Action != "emergency" && (len(tab) < 16 || len(tab) > 64) {
			send(w, 400, "Missing controller ID")
			return
		}
	default:
		send(w, 405, "Use GET or POST")
		return
	}
	var settings throttle.Settings
	eligible := false
	if cmd == nil || cmd.Action != "emergency" {
		if group, ok := strings.CutPrefix(id, "consist:"); ok {
			members, err := driveMembers(r.Context(), db, group)
			if err != nil {
				send(w, 503, "Cannot load consist")
				return
			}
			eligible = len(members) > 0
			settings.Members = members
		} else {
			err := db.DB.QueryRow(r.Context(), `SELECT throttle_profile, throttle_performance, speed_calibration FROM equipment WHERE id::text=$1 AND kind='Locomotive' AND NOT out_of_service`, id).Scan(&settings.Profile, &settings.Performance, &settings.Calibration)
			eligible = err == nil
			if (settings.Calibration != nil && !settings.Calibration.Valid()) || (err != nil && !errors.Is(err, pgx.ErrNoRows)) || (settings.Profile != nil && settings.Profile.Validate() != nil) || (settings.Performance != nil && settings.Performance.Validate() != nil) {
				send(w, 503, "Cannot load locomotive profile")
				return
			}
		}
	}
	if cmd != nil && cmd.Action == "configure" {
		cmd.Save = func(p throttle.Profile, perf throttle.Performance) error {
			ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
			defer cancel()
			result, err := db.DB.Exec(ctx, `UPDATE equipment SET throttle_profile=$2, throttle_performance=$3 WHERE id::text=$1 AND kind='Locomotive' AND NOT out_of_service`, id, p, perf)
			if err != nil || result.RowsAffected() != 1 {
				return errors.New("Could not save locomotive profile")
			}
			return nil
		}
	}
	state, changed, err := s.simulator.Apply(id, throttle.Controller{User: login.identity.Username, Tab: tab, Revoked: login.revoked, Expiry: login.expiry}, cmd, eligible, settings)
	if changed {
		s.publish("throttle")
	}
	if err != nil {
		send(w, 409, err.Error())
		return
	}
	if cmd != nil && cmd.Action == "configure" {
		s.publish("railroad")
	}
	send(w, 200, state)
}

func driveMembers(ctx context.Context, db roster.Store, id string) ([]throttle.Member, error) {
	rows, err := db.DB.Query(ctx, `SELECT e.id::text,
 coalesce((c.drive->e.id::text->>'reversed')::boolean,false),
 coalesce((c.drive->e.id::text->>'trim')::int,0),
 e.throttle_profile,e.throttle_performance,e.speed_calibration,e.out_of_service
 FROM consist c JOIN consist_member m ON m.consist_id=c.id
 JOIN equipment e ON e.id=m.equipment_id
 WHERE c.id::text=$1 AND e.kind='Locomotive' ORDER BY m.ordinal`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var units []throttle.Member
	for rows.Next() {
		var m throttle.Member
		var unavailable bool
		if err := rows.Scan(&m.ID, &m.Reversed, &m.Trim, &m.Profile, &m.Performance, &m.Calibration, &unavailable); err != nil {
			return nil, err
		}
		if unavailable || (m.Calibration != nil && !m.Calibration.Valid()) || m.Trim < -20 || m.Trim > 20 || (m.Profile != nil && m.Profile.Validate() != nil) || (m.Performance != nil && m.Performance.Validate() != nil) {
			return nil, nil
		}
		units = append(units, m)
	}
	return units, rows.Err()
}

// Place a virtual cab without writing equipment positions or changing ownership.
func (s *Server) placeCab(db roster.Store, w http.ResponseWriter, r *http.Request, login session) {
	if r.Method != "POST" {
		send(w, 405, "Use POST")
		return
	}
	var in layout.TrainInput
	if !decode(w, r, &in) {
		return
	}
	id := r.URL.Query().Get("id")
	actor := throttle.Controller{User: login.identity.Username, Tab: r.Header.Get("X-RailRuntime-Controller"), Revoked: login.revoked, Expiry: login.expiry}
	units := s.simulator.PlacementUnits(id, actor)
	if in.Action != "start" || len(units) == 0 {
		send(w, 409, "Take control and stop in Forward before placing this cab.")
		return
	}
	in.Cab = &layout.CabBinding{ID: id, Units: units, Ready: func() bool { return slices.Equal(units, s.simulator.PlacementUnits(id, actor)) }, Speed: func(boundary int) int {
		speed, changed := s.simulator.RouteSpeed(id, units, boundary)
		if changed {
			s.publish("throttle")
		}
		return speed
	}}
	store, detectors := s.network(layout.Store{DB: db.DB}, w, r)
	if detectors == nil {
		return
	}
	if err := s.bindReaders(r.Context(), store, &in); err != nil {
		result(w, 200, nil, err)
		return
	}
	// Prevent two simultaneous placements from claiming the same unit on different plans.
	s.placement.Lock()
	defer s.placement.Unlock()
	busy := false
	s.detectors.Range(func(_, v any) bool {
		other := v.(*layout.Detectors)
		busy = other != detectors && other.UsesCab(id, units)
		return !busy
	})
	if busy {
		send(w, 409, "This cab or locomotive is already running on another layout.")
		return
	}
	v, err := store.Detect(r.Context(), detectors, nil, &layout.TurnoutInput{Revision: in.Revision, Version: in.Version, Train: &in})
	if err == nil {
		s.publish("detection")
	}
	result(w, 200, v, err)
}
