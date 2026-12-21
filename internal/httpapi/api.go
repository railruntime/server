package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"

	"github.com/railruntime/server/internal/roster"
)

func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func result(w http.ResponseWriter, status int, v any, err error) {
	var invalid roster.Invalid
	switch {
	case err == nil:
		send(w, status, v)
	case errors.As(err, &invalid):
		send(w, 400, err.Error())
	case errors.Is(err, roster.ErrNotFound):
		send(w, 404, err.Error())
	case errors.Is(err, roster.ErrExists), errors.Is(err, roster.ErrMissing):
		send(w, 409, err.Error())
	default:
		log.Printf("database: %v", err)
		send(w, 500, "Database unavailable.")
	}
}
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media != "application/json" {
		send(w, 415, "Expected JSON.")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		send(w, 400, "Invalid request.")
		return false
	}
	return true
}
func routes(s roster.Store, assets http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if s.DB.Ping(r.Context()) != nil {
			send(w, 503, "Unavailable")
			return
		}
		send(w, 200, "ok")
	})
	mux.HandleFunc("GET /api/roster", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Read(r.Context())
		result(w, 200, v, err)
	})
	mux.HandleFunc("POST /api/railroad", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Name string }
		if !decode(w, r, &body) {
			return
		}
		v, err := s.Create(r.Context(), body.Name)
		result(w, 201, v, err)
	})
	mux.HandleFunc("POST /api/equipment", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Kind, RoadNumber string }
		if !decode(w, r, &body) {
			return
		}
		v, err := s.Add(r.Context(), body.Kind, body.RoadNumber)
		result(w, 201, v, err)
	})
	mux.HandleFunc("PUT /api/equipment/{id}", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Kind, RoadNumber string }
		if !decode(w, r, &body) {
			return
		}
		v, err := s.Update(r.Context(), r.PathValue("id"), body.Kind, body.RoadNumber)
		result(w, 200, v, err)
	})
	mux.HandleFunc("DELETE /api/equipment/{id}", func(w http.ResponseWriter, r *http.Request) {
		result(w, 200, "Deleted", s.Delete(r.Context(), r.PathValue("id")))
	})
	mux.Handle("GET /", assets)
	return mux
}
