// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http"

	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

type fleetEntry struct {
	Calibration *speedCalibration     `json:"calibration,omitempty"`
	Reversed    bool                  `json:"reversed,omitempty"`
	Trim        int                   `json:"trim,omitempty"`
	ID          string                `json:"id"`
	Mark        string                `json:"reportingMark"`
	Number      string                `json:"roadNumber"`
	Class       string                `json:"classification"`
	Profile     throttle.Profile      `json:"profile"`
	Performance *throttle.Performance `json:"performance"`
}

// Read all slots from one snapshot without opening a cab or copying live state.
func handheldFleet(store roster.Store, w http.ResponseWriter, r *http.Request) {
	ids := r.URL.Query()["id"]
	group := r.URL.Query().Get("consist")
	if len(ids) == 0 || len(ids) > 4 || (group != "" && len(ids) < 2) {
		send(w, 400, "Select one to four locomotives or a consist with two to four locomotives.")
		return
	}
	rows, err := store.DB.Query(r.Context(), `SELECT e.id::text,e.reporting_mark,e.road_number,e.classification,e.throttle_profile,e.throttle_performance,e.speed_calibration,
 e.out_of_service,coalesce(c.name,''),coalesce((c.drive->e.id::text->>'reversed')::boolean,false),
 coalesce((c.drive->e.id::text->>'trim')::int,0)
 FROM equipment e
 LEFT JOIN consist_member m ON m.equipment_id=e.id AND $2::text<>''
 LEFT JOIN consist c ON c.id=m.consist_id
 WHERE e.kind='Locomotive' AND (($2='' AND e.id::text=ANY($1::text[])) OR c.id::text=$2)
 ORDER BY m.ordinal,array_position($1::text[],e.id::text)`, ids, group)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer rows.Close()
	fleet := make([]fleetEntry, 0, len(ids))
	var name string
	for rows.Next() {
		var unavailable bool
		var e fleetEntry
		if err := rows.Scan(&e.ID, &e.Mark, &e.Number, &e.Class, &e.Profile, &e.Performance, &e.Calibration, &unavailable, &name, &e.Reversed, &e.Trim); err != nil {
			result(w, 200, nil, err)
			return
		}
		if unavailable || len(fleet) >= len(ids) || ids[len(fleet)] != e.ID || e.Trim < -20 || e.Trim > 20 {
			send(w, 409, "Check consist order and locomotive availability.")
			return
		}
		if e.Profile == nil {
			e.Profile = throttle.DefaultProfile()
		}
		if e.Performance == nil {
			p := throttle.DefaultPerformance()
			e.Performance = &p
		}
		if (e.Calibration != nil && !e.Calibration.valid()) || e.Profile.Validate() != nil || e.Performance.Validate() != nil {
			send(w, 409, "Check the saved locomotive settings.")
			return
		}
		fleet = append(fleet, e)
	}
	if rows.Err() != nil {
		result(w, 200, nil, rows.Err())
		return
	}
	if len(fleet) != len(ids) {
		send(w, 409, "Choose distinct in-service locomotives. Reload the roster if it has changed.")
		return
	}
	doc := map[string]any{"format": "railruntime.handheld.v1", "locomotives": fleet}
	if group != "" {
		doc["format"] = "railruntime.consist.v1"
		doc["consist"] = map[string]string{"id": group, "name": name}
	}
	send(w, 200, doc)
}
