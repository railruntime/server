// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"time"

	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
)

type decoderView struct {
	Device      string         `json:"device"`
	EquipmentID string         `json:"equipmentId"`
	Name        string         `json:"name"`
	Instance    string         `json:"instance"`
	Control     *bench.Control `json:"control"`
	Mine        bool           `json:"mine"`
	Sample      *bench.Sample  `json:"sample"`
	Trip        bool           `json:"trip"`
}

func actorID(session, tab, device, equipment string) string {
	hash := sha256.Sum256([]byte(session + "\x00" + tab + "\x00" + device + "\x00" + equipment))
	return hex.EncodeToString(hash[:])
}

func (s *Server) decoderRequest(store roster.Store, w http.ResponseWriter, r *http.Request, session string) {
	tab := r.Header.Get("X-RailRuntime-Controller")
	if len(tab) < 16 || len(tab) > 64 {
		send(w, 400, "Missing controller ID.")
		return
	}
	ctx := r.Context()
	if r.Method == "GET" {
		views := []decoderView{}
		if len(s.Devices) == 0 {
			send(w, 200, views)
			return
		}
		rows, err := store.DB.Query(ctx, `SELECT b.device,b.equipment_id::text FROM bench_binding b JOIN equipment e ON e.id=b.equipment_id WHERE b.device=ANY($1::text[]) AND e.kind='Locomotive' AND NOT e.out_of_service`, s.Devices.IDs())
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer rows.Close()
		bindings := map[string]string{}
		for rows.Next() {
			var d, id string
			if err := rows.Scan(&d, &id); err != nil {
				result(w, 200, nil, err)
				return
			}
			bindings[d] = id
		}
		for _, d := range s.Devices {
			status := d.Monitor.Status(time.Now())
			id := bindings[status.Device]
			if id == "" {
				continue
			}
			v := decoderView{Name: d.Name, Device: status.Device, EquipmentID: id}
			if o := status.Reading; o != nil {
				v.Instance, v.Sample, v.Trip = o.Instance, o.Sample, o.Trip
				if o.Control != nil && o.Ready {
					c := *o.Control
					v.Mine = c.Actor == actorID(session, tab, status.Device, id)
					c.Actor = ""
					v.Control = &c
				}
			}
			views = append(views, v)
		}
		result(w, 200, views, rows.Err())
		return
	}
	if r.Method != "POST" {
		send(w, 405, "Use GET or POST.")
		return
	}
	var req bench.Request
	if !decode(w, r, &req) {
		return
	}
	for _, d := range s.Devices {
		if d.Monitor.Status(time.Now()).Device != req.Device {
			continue
		}
		tx, err := store.DB.Begin(ctx)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer tx.Rollback(ctx)
		var id string
		err = tx.QueryRow(ctx, `SELECT e.id::text FROM equipment e JOIN bench_binding b ON b.equipment_id=e.id
 WHERE b.device=$1 AND e.id::text=$2 AND e.kind='Locomotive' AND (NOT e.out_of_service OR $3) FOR SHARE`, req.Device, req.EquipmentID, req.Action == "stop").Scan(&id)
		if err != nil {
			send(w, 409, "Binding unavailable. Check the decoder console.")
			return
		}
		if err = d.Monitor.Forward(ctx, actorID(session, tab, req.Device, id), req); err != nil {
			send(w, 409, err.Error())
			return
		}
		send(w, 202, "Forwarded")
		return
	}
	send(w, 409, "Decoder unavailable.")
}
