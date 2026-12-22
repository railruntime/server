package httpapi

import (
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/railruntime/server/internal/roster"
)

func maintenanceRoutes(m *http.ServeMux, s roster.Store) {
	const path = "/api/equipment/{id}/maintenance"
	validID := func(w http.ResponseWriter, r *http.Request) bool {
		var id pgtype.UUID
		if id.Scan(r.PathValue("id")) != nil {
			send(w, 400, "Invalid equipment ID.")
			return false
		}
		return true
	}
	m.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
		if !validID(w, r) {
			return
		}
		var before int64
		if raw := r.URL.Query().Get("before"); raw != "" {
			n, err := strconv.ParseInt(raw, 10, 64)
			if err != nil || n < 1 {
				send(w, 400, "Invalid service history cursor.")
				return
			}
			before = n
		}
		rows, err := s.ServiceHistory(r.Context(), r.PathValue("id"), before)
		result(w, 200, rows, err)
	})
	m.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
		var in roster.ServiceInput
		if !validID(w, r) || !decode(w, r, &in) {
			return
		}
		state, err := s.RecordService(r.Context(), r.PathValue("id"), in)
		result(w, 201, state, err)
	})
}
