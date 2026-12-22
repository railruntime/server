// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
	"net/http"
	"time"
)

type benchEvent struct {
	At      time.Time `json:"at"`
	Message string    `json:"message"`
}

func (server *Server) benchRequest(s roster.Store, w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	status := server.Monitor.Status(time.Now())
	if r.Method == "GET" {
		if status.Device == "" {
			send(w, 200, status)
			return
		}
		var id string
		err := s.DB.QueryRow(ctx, `SELECT coalesce((SELECT b.equipment_id::text FROM bench_binding b JOIN equipment e ON b.equipment_id=e.id WHERE b.device=$1 AND e.kind='Locomotive'),'')`, status.Device).Scan(&id)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		rows, err := s.DB.Query(ctx, `SELECT observed,message FROM bench_event WHERE device=$1 ORDER BY id DESC LIMIT 20`, status.Device)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer rows.Close()
		events := []benchEvent{}
		for rows.Next() {
			var e benchEvent
			if err = rows.Scan(&e.At, &e.Message); err != nil {
				result(w, 200, nil, err)
				return
			}
			events = append(events, e)
		}
		sendState := server.Monitor.Status(time.Now())
		result(w, 200, map[string]any{"device": status.Device, "online": sendState.Online, "reading": sendState.Reading, "equipmentId": id, "events": events}, rows.Err())
		return
	}
	if r.Method != "PUT" {
		send(w, 405, "Use GET or PUT.")
		return
	}
	var in struct {
		Device      string
		EquipmentID *string
	}
	if !decode(w, r, &in) {
		return
	}
	saveBinding(s, w, r, status, in.Device, in.EquipmentID)
}

func saveBinding(s roster.Store, w http.ResponseWriter, r *http.Request, status bench.Status, device string, equipment *string) {
	ctx := r.Context()
	if status.Device == "" || device != status.Device || equipment == nil {
		send(w, 409, "Refresh the bench connection.")
		return
	}
	if *equipment == "" {
		_, err := s.DB.Exec(ctx, "DELETE FROM bench_binding WHERE device=$1", status.Device)
		result(w, 200, "Unbound", err)
		return
	}
	if !status.Online {
		send(w, 409, "Connect the bench before binding.")
		return
	}
	tag, err := s.DB.Exec(ctx, `INSERT INTO bench_binding(device,equipment_id)
 SELECT $1,id FROM equipment WHERE id::text=$2 AND kind='Locomotive' FOR UPDATE
 ON CONFLICT(device) DO UPDATE SET equipment_id=excluded.equipment_id`, status.Device, *equipment)
	if err == nil && tag.RowsAffected() == 0 {
		send(w, 400, "Choose a roster locomotive.")
		return
	}
	result(w, 200, "Bound", err)
}
