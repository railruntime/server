// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
)

type deviceView struct {
	bench.Status
	PairedAt       *time.Time `json:"pairedAt"`
	ConfiguredName string     `json:"configuredName"`
	Name           string     `json:"name"`
	Port           int        `json:"port"`
	EquipmentID    string     `json:"equipmentId"`
	Events         []struct {
		At      time.Time `json:"at"`
		Message string    `json:"message"`
	} `json:"events"`
}

// One query per refresh, with an indexed event limit for each device.
func (server *Server) devices(s roster.Store, r *http.Request) ([]deviceView, error) {
	views := make([]deviceView, 0, len(server.Devices))
	if len(server.Devices) == 0 {
		return views, nil
	}
	rows, err := s.DB.Query(r.Context(), `
 SELECT p.paired_at,coalesce(p.label,''),coalesce(b.equipment_id::text,''),coalesce((
 SELECT json_agg(recent ORDER BY recent.at DESC,recent.id DESC) FROM (
 (SELECT id, observed AS "at", message FROM bench_event WHERE device=d.device ORDER BY id DESC LIMIT 20)
 UNION ALL
 (SELECT id, observed AS "at", message FROM bench_journal WHERE device=d.device ORDER BY id DESC LIMIT 20)
 ORDER BY "at" DESC,id DESC LIMIT 20
 ) recent),'[]')
 FROM unnest($1::text[]) WITH ORDINALITY AS d(device,position)
 LEFT JOIN bench_pairing p USING(device) LEFT JOIN bench_binding b ON b.device=d.device ORDER BY d.position`, server.Devices.IDs())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		device := server.Devices[len(views)]
		view := deviceView{ConfiguredName: device.Name, Port: device.Port, Status: device.Monitor.Status(time.Now())}
		if view.Reading != nil && view.Reading.Control != nil {
			c := *view.Reading.Control
			c.Actor, c.Requester, c.Reserved = "", "", ""
			view.Reading.Control = &c
		}
		if err := rows.Scan(&view.PairedAt, &view.Name, &view.EquipmentID, &view.Events); err != nil {
			return nil, err
		}
		if view.Name == "" {
			view.Name = device.Name
		}
		views = append(views, view)
	}
	return views, rows.Err()
}

func (server *Server) benchRequest(s roster.Store, w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		views, err := server.devices(s, r)
		if r.URL.Path == "/api/bench" {
			if len(views) == 0 {
				result(w, 200, bench.Status{}, err)
				return
			}
			result(w, 200, views[0], err)
		} else {
			result(w, 200, views, err)
		}
		return
	}
	if r.Method != "PUT" {
		send(w, 405, "Use GET or PUT.")
		return
	}
	var in struct {
		Device      string
		Paired      *bool
		Label       string
		EquipmentID *string
	}
	if !decode(w, r, &in) {
		return
	}
	for _, d := range server.Devices {
		status := d.Monitor.Status(time.Now())
		if status.Device == in.Device {
			if in.Paired != nil {
				if in.EquipmentID != nil {
					send(w, 400, "Pair and assign separately.")
					return
				}
				savePairing(s, w, r, status, *in.Paired, strings.TrimSpace(in.Label))
				return
			}
			saveBinding(s, w, r, status, server.Devices.IDs(), in.EquipmentID)
			return
		}
	}
	send(w, 409, "Device configuration changed. Refresh Devices.")
}

func saveBinding(s roster.Store, w http.ResponseWriter, r *http.Request, status bench.Status, configured []string, equipment *string) {
	ctx := r.Context()
	device := status.Device
	if device == "" || equipment == nil {
		send(w, 409, "Refresh the bench connection.")
		return
	}
	if o := status.Reading; o != nil && o.Control != nil {
		c := o.Control
		if c.Owner != "none" || c.Offered != "none" || c.State == "uncertain" || c.Demand != 0 || (c.Speed != nil && *c.Speed != 0) {
			send(w, 409, "Stop the decoder and close any offer before changing its binding.")
			return
		}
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
	// Serialize assignments on the target row, then check ownership using a fresh snapshot.
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer tx.Rollback(ctx)
	var id string
	err = tx.QueryRow(ctx, "SELECT id::text FROM equipment WHERE id::text=$1 AND kind='Locomotive' FOR UPDATE", *equipment).Scan(&id)
	if err == pgx.ErrNoRows {
		send(w, 400, "Choose a roster locomotive.")
		return
	}
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	if err = tx.QueryRow(ctx, "SELECT device FROM bench_pairing WHERE device=$1 FOR UPDATE", device).Scan(&device); err == pgx.ErrNoRows {
		send(w, 409, "Pair this simulator before assigning a locomotive.")
		return
	} else if err != nil {
		result(w, 200, nil, err)
		return
	}
	var taken bool
	err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM bench_binding WHERE equipment_id=$1 AND device<>$2 AND device=ANY($3::text[]))", id, device, configured).Scan(&taken)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	if taken {
		send(w, 409, "Remove the other device’s binding first.")
		return
	}
	// Retire a removed device's binding only on explicit replacement.
	_, err = tx.Exec(ctx, "DELETE FROM bench_binding WHERE equipment_id=$1 AND device<>$2", id, device)
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO bench_binding(device,equipment_id) VALUES($1,$2)
 ON CONFLICT(device) DO UPDATE SET equipment_id=excluded.equipment_id`, device, id)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	result(w, 200, "Bound", err)
}

// Pairing registers an already authenticated simulator. No radio keys are exchanged.
func savePairing(s roster.Store, w http.ResponseWriter, r *http.Request, status bench.Status, pair bool, label string) {
	ctx := r.Context()
	if pair && !status.Online {
		send(w, 409, "Connect the simulator before pairing.")
		return
	}
	if label != "" && !validShortName(label) {
		send(w, 400, "Use a device name of up to 48 printable characters.")
		return
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer tx.Rollback(ctx)
	device := status.Device
	event := "Simulator paired"
	if pair {
		tag, e := tx.Exec(ctx, "INSERT INTO bench_pairing(device,label) VALUES($1,$2) ON CONFLICT DO NOTHING", device, label)
		err = e
		if err == nil && tag.RowsAffected() == 0 {
			send(w, 409, "Simulator already paired. Refresh Devices.")
			return
		}
	} else {
		// Serialize against assignment before checking for a binding in a fresh snapshot.
		err = tx.QueryRow(ctx, "SELECT device FROM bench_pairing WHERE device=$1 FOR UPDATE", device).Scan(&device)
		if err == pgx.ErrNoRows {
			send(w, 409, "Simulator already unpaired.")
			return
		}
		if err == nil {
			tag, e := tx.Exec(ctx, "DELETE FROM bench_pairing WHERE device=$1 AND NOT EXISTS (SELECT FROM bench_binding WHERE device=$1)", device)
			err = e
			if err == nil && tag.RowsAffected() == 0 {
				send(w, 409, "Remove the locomotive binding before unpairing.")
				return
			}
		}
		event = "Simulator unpaired"
	}
	if err == nil {
		err = bench.RecordEvents(ctx, tx, device, []string{event})
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	result(w, 200, event, err)
}
