package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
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
		err := db.DB.QueryRow(r.Context(), `SELECT throttle_profile, throttle_performance FROM equipment WHERE id::text=$1 AND kind='Locomotive' AND NOT out_of_service`, id).Scan(&settings.Profile, &settings.Performance)
		eligible = err == nil
		if (err != nil && !errors.Is(err, pgx.ErrNoRows)) || (settings.Profile != nil && settings.Profile.Validate() != nil) || (settings.Performance != nil && settings.Performance.Validate() != nil) {
			send(w, 503, "Cannot load locomotive profile")
			return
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
	send(w, 200, state)
}
