// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"net/http"
	"time"

	"github.com/railruntime/server/internal/roster"
)

type readinessRow struct {
	NextInspection string     `json:"nextInspection,omitempty"`
	ProfileID      string     `json:"profileId"`
	ClockError     bool       `json:"clockError"`
	ID             string     `json:"id"`
	Name           string     `json:"name"`
	Model          string     `json:"model"`
	Out            bool       `json:"outOfService"`
	Status         string     `json:"status"`
	Tested         *time.Time `json:"tested,omitempty"`
	Changed        []string   `json:"changed"`
	Failed         []string   `json:"failed"`
}

// A late import of an older run must not supersede newer test evidence.
func fleetReadiness(s roster.Store, w http.ResponseWriter, r *http.Request) {
	rows, err := s.DB.Query(r.Context(), `SELECT e.id::text,trim(e.reporting_mark || ' ' || e.road_number),
 e.classification,e.out_of_service,coalesce(to_char(e.next_inspection,'YYYY-MM-DD'),''),e.throttle_profile,e.throttle_performance,e.speed_calibration,h.report,
 EXISTS(SELECT 1 FROM simulated_commissioning WHERE equipment_id=e.id AND (report->>'timestamp')::timestamptz>imported_at)
 FROM equipment e LEFT JOIN LATERAL (
 SELECT report FROM simulated_commissioning
 WHERE equipment_id=e.id AND (report->>'timestamp')::timestamptz<=imported_at ORDER BY (report->>'timestamp')::timestamptz DESC,id DESC LIMIT 1
 ) h ON true WHERE e.kind='Locomotive' ORDER BY e.reporting_mark,e.road_number,e.id`)
	if err != nil {
		result(w, 200, nil, err)
		return
	}
	defer rows.Close()
	fleet := []readinessRow{}
	for rows.Next() {
		var e fleetEntry
		var report *commissionReport
		row := readinessRow{Status: "untested", Changed: []string{}, Failed: []string{}}
		if err := rows.Scan(&row.ID, &row.Name, &row.Model, &row.Out, &row.NextInspection, &e.Profile, &e.Performance, &e.Calibration, &report, &row.ClockError); err != nil {
			result(w, 200, nil, err)
			return
		}
		e.SetDefaults()
		row.ProfileID = e.Configuration.ID(row.ID)
		if row.ClockError {
			row.Status = "review"
		}
		if report != nil {
			row.Tested = &report.Timestamp
			row.Changed = reportChanges(e, *report)
			seen := map[string]bool{}
			for _, c := range report.Checks {
				if !*c.Passed && !seen[c.Stage] {
					row.Failed = append(row.Failed, c.Stage)
					seen[c.Stage] = true
				}
			}
			switch {
			case len(row.Failed) > 0:
				row.Status = "failed"
			case report.Format != reportVersion:
				row.Status = "review"
			case len(row.Changed) > 0:
				row.Status = "changed"
			default:
				row.Status = "passed"
			}
		}
		fleet = append(fleet, row)
	}
	result(w, 200, fleet, rows.Err())
}
