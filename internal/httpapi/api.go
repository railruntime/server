package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"

	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/operations"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func result(w http.ResponseWriter, status int, v any, err error) {
	var invalid roster.Invalid
	var simError economy.Invalid
	var bad layout.Invalid
	var conflict layout.Conflict
	switch {
	case err == nil:
		send(w, status, v)
	case errors.As(err, &simError):
		send(w, 400, err.Error())
	case errors.Is(err, economy.LocalConflict), errors.Is(err, economy.Conflict), errors.Is(err, economy.ClaimConflict):
		send(w, 409, err.Error())
	case errors.As(err, &bad):
		send(w, 400, err.Error())
	case errors.As(err, &conflict):
		send(w, 409, err.Error())
	case errors.Is(err, layout.Missing):
		send(w, 404, err.Error())
	case errors.As(err, &invalid):
		send(w, 400, err.Error())
	case errors.Is(err, roster.ErrNotFound):
		send(w, 404, err.Error())
	case errors.Is(err, roster.ErrServiceChanged), errors.Is(err, roster.ErrChanged), errors.Is(err, roster.ErrFreight), errors.Is(err, roster.ErrMember), errors.Is(err, roster.ErrExists), errors.Is(err, roster.ErrMissing):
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
	limit := int64(4096)
	if _, ok := v.(*roster.Input); ok {
		limit = 7 << 20
	}
	switch v.(type) {
	case *rfidPassage:
		limit = 16 << 10
	case *commissionReport:
		limit = 64 << 10
	case *presetFile:
		limit = 2 << 20
	case *layout.Plan, *layout.TraceRequest:
		limit = 10 << 20
	case *layout.Consist, *layout.Industry:
		limit = 1 << 20
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		send(w, 400, "Invalid request.")
		return false
	}
	return true
}
func (server *Server) routes(s roster.Store, assets http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/performance-presets", func(w http.ResponseWriter, r *http.Request) {
		send(w, 200, throttle.PerformancePresets())
	})
	layoutRoutes(mux, layout.Store{DB: s.DB}, server)
	maintenanceRoutes(mux, s)
	operatingRoutes(mux, operations.Store{DB: s.DB})
	sim := func(r *http.Request) economy.Store {
		return economy.Store{DB: s.DB, EconomyID: r.URL.Query().Get("economyId")}
	}
	for _, pattern := range []string{"POST /api/economies", "PUT /api/economies/{id}"} {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			var d economy.Definition
			if !decode(w, r, &d) {
				return
			}
			status := 200
			if r.Method == "POST" {
				status = 201
			}
			saved, err := sim(r).Save(r.Context(), r.PathValue("id"), d)
			result(w, status, saved, err)
		})
	}
	mux.HandleFunc("PUT /api/layouts/{id}/economy", func(w http.ResponseWriter, r *http.Request) {
		var m economy.Membership
		if !decode(w, r, &m) {
			return
		}
		result(w, 200, "Updated", sim(r).Assign(r.Context(), r.PathValue("id"), m))
	})
	for _, pattern := range []string{"POST /api/freight/links", "PUT /api/freight/links/{id}", "DELETE /api/freight/links/{id}"} {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			var l economy.Link
			if !decode(w, r, &l) {
				return
			}
			status := 200
			if r.Method == "POST" {
				status = 201
			}
			saved, err := sim(r).SaveLink(r.Context(), r.PathValue("id"), l, r.Method == "DELETE")
			result(w, status, saved, err)
		})
	}
	mux.HandleFunc("GET /api/freight", func(w http.ResponseWriter, r *http.Request) {
		board, err := sim(r).Freight(r.Context())
		result(w, 200, board, err)
	})
	mux.HandleFunc("PUT /api/freight/capacity", func(w http.ResponseWriter, r *http.Request) {
		var in economy.Capacity
		if !decode(w, r, &in) {
			return
		}
		result(w, 200, "Saved", sim(r).SetCapacity(r.Context(), in))
	})
	mux.HandleFunc("POST /api/freight/local", func(w http.ResponseWriter, r *http.Request) {
		var cmd economy.LocalCommand
		if !decode(w, r, &cmd) {
			return
		}
		changed, err := sim(r).Local(r.Context(), cmd)
		if err == nil && changed {
			server.simulator.InvalidateConsist(cmd.ConsistID)
			server.publish("railroad")
		}
		result(w, 200, "Saved", err)
	})
	mux.HandleFunc("POST /api/freight", func(w http.ResponseWriter, r *http.Request) {
		var in economy.Dispatch
		if !decode(w, r, &in) {
			return
		}
		count, err := sim(r).Dispatch(r.Context(), in)
		result(w, 200, map[string]int{"created": count}, err)
	})
	mux.HandleFunc("GET /api/economy", func(w http.ResponseWriter, r *http.Request) {
		state, err := sim(r).Read(r.Context())
		result(w, 200, state, err)
	})
	mux.HandleFunc("POST /api/economy/clock", func(w http.ResponseWriter, r *http.Request) {
		var cmd economy.Change
		if !decode(w, r, &cmd) {
			return
		}
		switch cmd.Action {
		case "settings", "pause", "resume", "advance":
			result(w, 200, "Updated", sim(r).Tick(r.Context(), cmd))
		default:
			send(w, 400, "Unknown clock action.")
		}
	})
	mux.HandleFunc("PUT /api/economy/railroad", func(w http.ResponseWriter, r *http.Request) {
		var in economy.Rates
		if !decode(w, r, &in) {
			return
		}
		result(w, 200, "Saved", sim(r).SetRates(r.Context(), in))
	})
	mux.HandleFunc("PUT /api/economy/recipe", func(w http.ResponseWriter, r *http.Request) {
		var in economy.Recipe
		if !decode(w, r, &in) {
			return
		}
		result(w, 200, "Updated", sim(r).SetRecipe(r.Context(), in))
	})
	mux.HandleFunc("PUT /api/economy/inventory", func(w http.ResponseWriter, r *http.Request) {
		var in economy.Setting
		if !decode(w, r, &in) {
			return
		}
		result(w, 200, "Updated", sim(r).Configure(r.Context(), in))
	})
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if s.DB.Ping(r.Context()) != nil {
			send(w, 503, "Unavailable")
			return
		}
		send(w, 200, "ok")
	})
	calibrationRoutes(mux, s)
	commissionRoutes(mux, s)
	mux.HandleFunc("GET /api/handheld-fleet", func(w http.ResponseWriter, r *http.Request) { handheldFleet(s, w, r) })
	mux.HandleFunc("GET /api/roster", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Read(r.Context())
		result(w, 200, v, err)
	})
	mux.HandleFunc("PUT /api/railroad", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			ID       string `json:"id"`
			Name     string `json:"name"`
			Revision int64  `json:"revision"`
			Advance  int    `json:"advanceMinutes"`
			Load     *int   `json:"loadMinutes"`
			Unload   *int   `json:"unloadMinutes"`
		}
		if !decode(w, r, &in) {
			return
		}
		if in.Load == nil || in.Unload == nil {
			send(w, 400, "Enter both handling times.")
			return
		}
		saved, err := s.UpdateRailroad(r.Context(), roster.Railroad{ID: in.ID, Name: in.Name, Revision: in.Revision, Advance: in.Advance, Load: *in.Load, Unload: *in.Unload})
		result(w, 200, saved, err)
	})
	mux.HandleFunc("POST /api/railroad", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Name string }
		if !decode(w, r, &body) {
			return
		}
		v, err := s.Create(r.Context(), body.Name)
		result(w, 201, v, err)
	})
	saveEquipment := func(w http.ResponseWriter, r *http.Request) { server.saveEquipment(s, w, r) }
	mux.HandleFunc("POST /api/equipment", saveEquipment)
	mux.HandleFunc("PUT /api/equipment/{id}", saveEquipment)
	mux.HandleFunc("DELETE /api/equipment/{id}", func(w http.ResponseWriter, r *http.Request) {
		result(w, 200, "Deleted", s.Delete(r.Context(), r.PathValue("id")))
	})
	mux.HandleFunc("GET /api/equipment/{id}/photo", func(w http.ResponseWriter, r *http.Request) {
		data, err := s.Photo(r.Context(), r.PathValue("id"))
		if errors.Is(err, roster.ErrNotFound) {
			send(w, 404, "Photo unavailable.")
			return
		}
		if err != nil {
			result(w, 0, nil, err)
			return
		}
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Type", http.DetectContentType(data))
		w.Write(data)
	})
	mux.Handle("GET /", assets)
	return mux
}
