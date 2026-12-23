// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http"

	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

type fleetEntry struct {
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
	if len(ids) < 2 || len(ids) > 4 {
		send(w, 400, "Select two to four locomotives.")
		return
	}
	rows, err := store.DB.Query(r.Context(), `SELECT id::text,reporting_mark,road_number,classification,throttle_profile,throttle_performance
 FROM equipment WHERE id::text=ANY($1::text[]) AND kind='Locomotive' AND NOT out_of_service
 ORDER BY array_position($1::text[],id::text)`, ids)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer rows.Close()
	fleet := make([]fleetEntry, 0, len(ids))
	for rows.Next() {
		var e fleetEntry
		if err := rows.Scan(&e.ID, &e.Mark, &e.Number, &e.Class, &e.Profile, &e.Performance); err != nil {
			result(w, 200, nil, err)
			return
		}
		if e.Profile == nil {
			e.Profile = throttle.DefaultProfile()
		}
		if e.Performance == nil {
			p := throttle.DefaultPerformance()
			e.Performance = &p
		}
		if e.Profile.Validate() != nil || e.Performance.Validate() != nil {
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
	send(w, 200, map[string]any{"format": "railruntime.handheld.v1", "locomotives": fleet})
}
