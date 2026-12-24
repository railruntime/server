// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/railruntime/server/internal/roster"
)

func listSightings(store roster.Store, w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	query := r.URL.Query()
	var data json.RawMessage
	if !query.Has("equipmentId") && !query.Has("before") {
		err := store.DB.QueryRow(ctx, `SELECT coalesce(jsonb_object_agg(equipment_id,jsonb_build_object(
       'passageId',passage_id,'observedAt',observed_at,'locationId',location_id,
       'recordedId',recorded_id,'revision',revision,'place',place,'checkpoint',checkpoint,
       'superseded',superseded,'conflicting',conflicting)),'{}') FROM rfid_latest`).Scan(&data)
		result(w, 200, data, err)
		return
	}
	var id, before pgtype.UUID
	if id.Scan(query.Get("equipmentId")) != nil || !id.Valid || (query.Has("before") && (before.Scan(query.Get("before")) != nil || !before.Valid)) {
		send(w, 400, "Expected equipment and passage IDs.")
		return
	}
	err := store.DB.QueryRow(ctx, `WITH anchor AS (
    SELECT observed_at,received_at,passage_id FROM rfid_sighting WHERE equipment_id=$1 AND passage_id=$2
 ), page AS (
    SELECT * FROM rfid_sighting WHERE equipment_id=$1 AND
    ($2::uuid IS NULL OR (observed_at,received_at,passage_id)<(SELECT * FROM anchor))
    ORDER BY observed_at DESC,received_at DESC,passage_id DESC LIMIT 50
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'passageId',p.id,'observedAt',s.observed_at,'receivedAt',s.received_at,'actor',p.actor,
   'locationId',p.location_id,'place',p.place,'checkpoint',p.payload->>'checkpoint',
   'reader',p.payload->>'reader','simulatedRoute',p.simulated_route,'tag',s.tag,
   'label',p.matches->s.tag->>'label',
   'reads',(SELECT count(*) FROM jsonb_array_elements_text(p.payload->'reads') t(tag) WHERE t.tag=s.tag)
 ) ORDER BY s.observed_at DESC,s.received_at DESC,s.passage_id DESC),'[]')
 FROM page s JOIN rfid_passage p ON p.id=s.passage_id
 HAVING EXISTS(SELECT FROM equipment WHERE id=$1) AND ($2 IS NULL OR EXISTS(SELECT FROM anchor))`, id, before).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		err = roster.ErrNotFound
	}
	result(w, 200, data, err)
}
