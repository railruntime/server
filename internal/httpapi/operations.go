package httpapi

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/railruntime/server/internal/operations"
)

func operatingRoutes(m *http.ServeMux, s operations.Store) {
	const path = "/api/operating-sessions"
	m.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
		var before int64
		if raw := r.URL.Query().Get("before"); raw != "" {
			n, err := strconv.ParseInt(raw, 10, 64)
			if err != nil || n < 1 {
				send(w, 400, "Invalid cursor.")
				return
			}
			before = n
		}
		list, err := s.List(r.Context(), before)
		result(w, 200, list, err)
	})
	m.HandleFunc("GET "+path+"/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || id < 1 {
			send(w, 400, "Invalid session ID.")
			return
		}
		report, err := s.Report(r.Context(), id)
		if errors.Is(err, operations.Missing) {
			send(w, 404, err.Error())
			return
		}
		result(w, 200, report, err)
	})
	m.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
		var cmd operations.Command
		if !decode(w, r, &cmd) {
			return
		}
		id, err := s.Change(r.Context(), cmd)
		switch {
		case errors.Is(err, operations.Invalid), errors.Is(err, operations.InvalidExpense):
			send(w, 400, err.Error())
		case errors.Is(err, operations.Conflict):
			send(w, 409, err.Error())
		default:
			result(w, 200, map[string]int64{"id": id}, err)
		}
	})
}
