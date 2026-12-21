package httpapi

import (
	"github.com/railruntime/server/internal/layout"
	"net/http"
	"strconv"
)

func layoutRoutes(m *http.ServeMux, s layout.Store) {
	m.HandleFunc("GET /api/layout", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Read(r.Context())
		result(w, 200, v, err)
	})
	for _, pair := range []struct {
		pattern string
		status  int
	}{{"POST ", 201}, {"PUT ", 200}} {
		suffix := ""
		if pair.status == 200 {
			suffix = "/{id}"
		}
		m.HandleFunc(pair.pattern+"/api/locations"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var l layout.Location
			if !decode(w, r, &l) {
				return
			}
			v, err := s.SaveLocation(r.Context(), r.PathValue("id"), l)
			result(w, pair.status, v, err)
		})
		m.HandleFunc(pair.pattern+"/api/tracks"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var t layout.Track
			if !decode(w, r, &t) {
				return
			}
			v, err := s.SaveTrack(r.Context(), r.PathValue("id"), t)
			result(w, pair.status, v, err)
		})
	}
	for _, resource := range []string{"locations", "tracks"} {
		m.HandleFunc("DELETE /api/"+resource+"/{id}", func(w http.ResponseWriter, r *http.Request) {
			result(w, 200, "Deleted", s.Delete(r.Context(), r.PathValue("id"), resource == "tracks"))
		})
	}
	m.HandleFunc("POST /api/movements", func(w http.ResponseWriter, r *http.Request) {
		var in layout.Move
		if !decode(w, r, &in) {
			return
		}
		result(w, 201, "Recorded", s.Record(r.Context(), in))
	})
	m.HandleFunc("GET /api/movements", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		var before int64
		if raw := q.Get("before"); raw != "" {
			n, e := strconv.ParseInt(raw, 10, 64)
			if e != nil || n < 1 {
				send(w, 400, "Invalid cursor.")
				return
			}
			before = n
		}
		v, err := s.History(r.Context(), q.Get("equipmentId"), before)
		result(w, 200, v, err)
	})
}
