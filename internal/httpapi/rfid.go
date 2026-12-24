// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
)

var (
	rfidID    = regexp.MustCompile("^[a-z0-9][a-z0-9-]{0,47}$")
	rfidTag   = regexp.MustCompile("^([0-9A-F]{2}){1,32}$")
	passageID = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
)

type rfidPassage struct {
	Format     string   `json:"format"`
	ID         string   `json:"passageId"`
	Observed   string   `json:"observedAt"`
	Reader     string   `json:"reader"`
	Checkpoint string   `json:"checkpoint"`
	Reads      []string `json:"reads"`
}

func (server *Server) rfidRequest(s roster.Store, w http.ResponseWriter, r *http.Request, role string) {
	ctx := r.Context()
	if role != "admin" && (role != "operator" || (r.URL.Path != "/api/rfid" && r.URL.Path != "/api/rfid/passages" && r.URL.Path != "/api/rfid/sightings")) {
		send(w, 403, "Insufficient RFID permissions.")
		return
	}
	switch r.Method + " " + r.URL.Path {
	case "GET /api/rfid/sightings":
		listSightings(s, w, r)
	case "GET /api/rfid":
		var data json.RawMessage
		err := s.DB.QueryRow(ctx, `SELECT jsonb_build_object(
'tags',coalesce((SELECT jsonb_object_agg(equipment_id,tag) FROM rfid_assignment WHERE ended_at IS NULL),'{}'),
'checkpoints',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'reader',reader,'locationId',location_id) ORDER BY id) FROM rfid_checkpoint),'[]'),
'passages',coalesce((SELECT jsonb_agg(jsonb_build_object('report',payload,'simulatedRoute',simulated_route,'place',place,'locationId',location_id,'receivedAt',received_at,'actor',actor,'matches',matches) ORDER BY received_at DESC,id)
FROM (SELECT * FROM rfid_passage ORDER BY received_at DESC,id LIMIT 50) recent),'[]'))`).Scan(&data)
		result(w, 200, data, err)
	case "POST /api/rfid/checkpoints":
		var in struct{ ID, Reader, LocationID string }
		if !decode(w, r, &in) {
			return
		}
		if !rfidID.MatchString(in.ID) || !rfidID.MatchString(in.Reader) {
			send(w, 400, "Use lowercase checkpoint and reader IDs.")
			return
		}
		tag, err := s.DB.Exec(ctx, `INSERT INTO rfid_checkpoint(id,reader,location_id) SELECT $1,$2,id FROM location WHERE id::text=$3 ON CONFLICT DO NOTHING`, in.ID, in.Reader, in.LocationID)
		if err == nil && tag.RowsAffected() == 0 {
			err = layout.Conflict("Choose an existing location and an unused checkpoint ID.")
		}
		if err == nil {
			server.publish("rfid")
		}
		result(w, 201, "Checkpoint registered.", err)
	case "PUT /api/rfid/tags":
		var in struct {
			EquipmentID   string
			Tag, Previous *string
		}
		if !decode(w, r, &in) {
			return
		}
		if in.Tag == nil || in.Previous == nil || (*in.Tag != "" && !rfidTag.MatchString(*in.Tag)) {
			send(w, 400, "Supply the previous tag and a new tag in hexadecimal byte pairs or an empty string to remove.")
			return
		}
		err := assignTag(ctx, s, in.EquipmentID, *in.Previous, *in.Tag)
		if err == nil && *in.Previous != *in.Tag {
			server.publish("rfid")
		}
		result(w, 200, "Assignment saved.", err)
	case "POST /api/rfid/passages":
		var in rfidPassage
		if !decode(w, r, &in) {
			return
		}
		created, err := importPassage(ctx, s, in)
		if created {
			server.publish("rfid")
			send(w, 201, "Passage recorded.")
			return
		}
		result(w, 200, "Already recorded.", err)
	default:
		send(w, 404, "Unknown RFID operation.")
	}
}

func assignTag(ctx context.Context, s roster.Store, id, previous, next string) error {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// Serialize edits to this roster item even when no assignment exists.
	if err = tx.QueryRow(ctx, "SELECT id::text FROM equipment WHERE id::text=$1 FOR UPDATE", id).Scan(&id); errors.Is(err, pgx.ErrNoRows) {
		return roster.ErrNotFound
	} else if err != nil {
		return err
	}
	var current string
	if err = tx.QueryRow(ctx, `SELECT coalesce((SELECT tag FROM rfid_assignment WHERE equipment_id=$1 AND ended_at IS NULL),'')`, id).Scan(&current); err != nil {
		return err
	}
	if current != previous {
		return layout.Conflict("Assignment changed. Refresh before editing.")
	}
	if current == next {
		return nil
	}
	if _, err = tx.Exec(ctx, `UPDATE rfid_assignment SET ended_at=clock_timestamp() WHERE equipment_id=$1 AND ended_at IS NULL`, id); err != nil {
		return err
	}
	if next != "" {
		_, err = tx.Exec(ctx, `INSERT INTO rfid_assignment(equipment_id,tag) VALUES($1,$2)`, id, next)
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return layout.Conflict("Tag already assigned.")
		}
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func importPassage(ctx context.Context, s roster.Store, p rfidPassage) (bool, error) {
	return savePassage(ctx, s, p, "")
}

func savePassage(ctx context.Context, s roster.Store, p rfidPassage, route string) (bool, error) {
	const stamp = "2006-01-02T15:04:05.000Z"
	at, err := time.Parse(stamp, p.Observed)
	if err != nil || at.Format(stamp) != p.Observed || at.After(time.Now()) || p.Format != "railruntime.rfid.sim.v1" || !passageID.MatchString(p.ID) || !rfidID.MatchString(p.Reader) || !rfidID.MatchString(p.Checkpoint) || p.Reads == nil || len(p.Reads) > 128 {
		return false, layout.Invalid("Invalid simulated passage or future observation time.")
	}
	for _, tag := range p.Reads {
		if !rfidTag.MatchString(tag) {
			return false, layout.Invalid("Expected uppercase hexadecimal tag bytes.")
		}
	}
	payload, err := json.Marshal(p)
	if err != nil {
		return false, err
	}
	// Resolve and freeze the registry snapshot without writing to any operations table.
	res, err := s.DB.Exec(ctx, `INSERT INTO rfid_passage(id,actor,payload,location_id,place,simulated_route,matches)
SELECT $1,$2,$3,l.id,l.name,nullif($8::text,''),
(SELECT coalesce(jsonb_object_agg(a.tag,jsonb_build_object('equipmentId',a.equipment_id,
'label',coalesce(nullif(concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number),''),'Removed equipment'))),'{}')
FROM rfid_assignment a LEFT JOIN equipment e ON e.id=a.equipment_id
WHERE a.tag=ANY($4::text[]) AND a.assigned_at <= $5 AND (a.ended_at IS NULL OR a.ended_at > $5))
FROM rfid_checkpoint c JOIN location l ON l.id=c.location_id
WHERE c.id=$6 AND c.reader=$7 AND c.registered_at <= $5
ON CONFLICT(id) DO NOTHING`, p.ID, activity.Actor(ctx), payload, p.Reads, at, p.Checkpoint, p.Reader, route)
	if err != nil {
		return false, err
	}
	if res.RowsAffected() == 1 {
		return true, nil
	}
	var same bool
	err = s.DB.QueryRow(ctx, "SELECT payload=$2::jsonb FROM rfid_passage WHERE id=$1", p.ID, payload).Scan(&same)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, layout.Invalid("Register this checkpoint and reader at an active location before generating the file.")
	}
	if err == nil && !same {
		return false, layout.Conflict("Passage ID reused with different data.")
	}
	return false, err
}
