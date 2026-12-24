package httpapi

import (
	"github.com/railruntime/server/internal/layout"
	"net/http"
	"strconv"
)

func (server *Server) network(s layout.Store, w http.ResponseWriter, r *http.Request) (layout.Store, *layout.Detectors) {
	id := r.URL.Query().Get("layoutId")
	if id == "" {
		id = "main"
	}
	s.LayoutID = id
	if d, ok := server.detectors.Load(id); ok {
		return s, d.(*layout.Detectors)
	}
	var found bool
	if err := s.DB.QueryRow(r.Context(), "SELECT EXISTS(SELECT FROM track_layout WHERE id=$1)", id).Scan(&found); err != nil {
		result(w, 200, nil, err)
		return s, nil
	}
	if !found {
		result(w, 404, nil, layout.Missing)
		return s, nil
	}
	d, _ := server.detectors.LoadOrStore(id, new(layout.Detectors))
	return s, d.(*layout.Detectors)
}

func layoutRoutes(m *http.ServeMux, s layout.Store, server *Server) {
	scoped := func(pattern string, handler func(http.ResponseWriter, *http.Request, layout.Store, *layout.Detectors)) {
		m.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			store, d := server.network(s, w, r)
			if d != nil {
				handler(w, r, store, d)
			}
		})
	}

	scoped("PUT /api/layout/train", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var input layout.TrainInput
		if !decode(w, r, &input) {
			return
		}
		if input.Action == "start" {
			if err := server.bindReaders(r.Context(), s, &input); err != nil {
				result(w, 200, nil, err)
				return
			}
		}
		v, err := s.Detect(r.Context(), detectors, nil, &layout.TurnoutInput{Revision: input.Revision, Version: input.Version, Train: &input})
		result(w, 200, v, err)
	})
	scoped("GET /api/layout/detection", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		v, err := s.Detect(r.Context(), detectors, nil, nil)
		result(w, 200, v, err)
	})
	scoped("PUT /api/layout/detection", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var input layout.DetectorInput
		if !decode(w, r, &input) {
			return
		}
		v, err := s.Detect(r.Context(), detectors, &input, nil)
		result(w, 200, v, err)
	})
	scoped("PUT /api/layout/route", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var input struct {
			Release  bool   `json:"release"`
			Revision int64  `json:"revision"`
			Version  int64  `json:"version"`
			Name     string `json:"name"`
		}
		if !decode(w, r, &input) {
			return
		}
		v, err := s.Detect(r.Context(), detectors, nil, &layout.TurnoutInput{Revision: input.Revision, Version: input.Version, Name: input.Name, Route: true, Release: input.Release})
		result(w, 200, v, err)
	})
	scoped("PUT /api/layout/hub", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var input layout.HubCommand
		if !decode(w, r, &input) {
			return
		}
		v, err := s.Detect(r.Context(), detectors, nil, &layout.TurnoutInput{Revision: input.Revision, Version: input.Version, Hub: &input})
		if v.PairingCode != "" {
			v.PairingCode = peerToken(s.LayoutID, input.ID, v.PairingCode)
		}
		result(w, 200, v, err)
	})
	scoped("PUT /api/layout/turnout", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var input layout.TurnoutInput
		if !decode(w, r, &input) {
			return
		}
		v, err := s.Detect(r.Context(), detectors, nil, &input)
		result(w, 200, v, err)
	})
	scoped("POST /api/layout/trace", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var in layout.TraceRequest
		if !decode(w, r, &in) {
			return
		}
		v, err := in.Trace()
		result(w, 200, v, err)
	})
	scoped("GET /api/layout/plan", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		v, err := s.ReadPlan(r.Context())
		result(w, 200, v, err)
	})
	scoped("PUT /api/layout/plan", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
		var p layout.Plan
		if !decode(w, r, &p) {
			return
		}
		v, err := s.SavePlan(r.Context(), &p, detectors)
		if err == nil && r.URL.Query().Get("includeDrawing") == "true" {
			result(w, 200, map[string]any{"revision": v, "drawing": p.Drawing}, nil)
			return
		}
		result(w, 200, v, err)
	})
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
		m.HandleFunc(pair.pattern+"/api/sites"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var v layout.Site
			if !decode(w, r, &v) {
				return
			}
			saved, err := s.SaveSite(r.Context(), r.PathValue("id"), v)
			result(w, pair.status, saved, err)
		})
		m.HandleFunc(pair.pattern+"/api/layouts"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var v layout.Network
			if !decode(w, r, &v) {
				return
			}
			saved, err := s.SaveNetwork(r.Context(), r.PathValue("id"), v)
			result(w, pair.status, saved, err)
		})
		m.HandleFunc(pair.pattern+"/api/commodities"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var c layout.Commodity
			if !decode(w, r, &c) {
				return
			}
			v, err := s.SaveCommodity(r.Context(), r.PathValue("id"), c)
			result(w, pair.status, v, err)
		})
		m.HandleFunc(pair.pattern+"/api/industries"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var i layout.Industry
			if !decode(w, r, &i) {
				return
			}
			v, err := s.SaveIndustry(r.Context(), r.PathValue("id"), i)
			result(w, pair.status, v, err)
		})
		m.HandleFunc(pair.pattern+"/api/consists"+suffix, func(w http.ResponseWriter, r *http.Request) {
			var c layout.Consist
			if !decode(w, r, &c) {
				return
			}
			v, err := s.SaveConsist(r.Context(), r.PathValue("id"), c)
			result(w, pair.status, v, err)
		})
		scoped(pair.pattern+"/api/locations"+suffix, func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
			var l layout.Location
			if !decode(w, r, &l) {
				return
			}
			v, err := s.SaveLocation(r.Context(), r.PathValue("id"), l)
			result(w, pair.status, v, err)
		})
		scoped(pair.pattern+"/api/tracks"+suffix, func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
			var t layout.Track
			if !decode(w, r, &t) {
				return
			}
			v, err := s.SaveTrack(r.Context(), r.PathValue("id"), t)
			result(w, pair.status, v, err)
		})
	}
	for _, resource := range []string{"locations", "tracks"} {
		scoped("DELETE /api/"+resource+"/{id}", func(w http.ResponseWriter, r *http.Request, s layout.Store, detectors *layout.Detectors) {
			result(w, 200, "Deleted", s.Delete(r.Context(), r.PathValue("id"), resource == "tracks"))
		})
	}
	for _, resource := range []string{"commodities", "industries"} {
		m.HandleFunc("DELETE /api/"+resource+"/{id}", func(w http.ResponseWriter, r *http.Request) {
			rev, err := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
			if err != nil || rev < 1 {
				send(w, 400, "Current revision required.")
				return
			}
			result(w, 200, "Deleted", s.DeleteCatalogEntry(r.Context(), r.PathValue("id"), rev, resource == "industries"))
		})
	}
	m.HandleFunc("DELETE /api/consists/{id}", func(w http.ResponseWriter, r *http.Request) {
		rev, err := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
		if err != nil || rev < 1 {
			send(w, 400, "Current revision required.")
			return
		}
		result(w, 200, "Disbanded", s.Disband(r.Context(), r.PathValue("id"), rev))
	})
	m.HandleFunc("POST /api/consists/{id}/movements", func(w http.ResponseWriter, r *http.Request) {
		var move layout.TrainMove
		if !decode(w, r, &move) {
			return
		}
		result(w, 201, "Recorded", s.MoveConsist(r.Context(), r.PathValue("id"), move, recordedBy(r)))
	})
	m.HandleFunc("POST /api/movements", func(w http.ResponseWriter, r *http.Request) {
		var in layout.Move
		if !decode(w, r, &in) {
			return
		}
		result(w, 201, "Recorded", s.Record(r.Context(), in, recordedBy(r)))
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
