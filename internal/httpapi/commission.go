// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

type benchCheck struct {
	Stage  string `json:"stage"`
	Passed *bool  `json:"passed"`
	Detail string `json:"detail"`
}
type commissionReport struct {
	Format     string    `json:"format"`
	Simulated  bool      `json:"simulated"`
	Timestamp  time.Time `json:"timestamp"`
	Slot       *int      `json:"slot"`
	Locomotive struct {
		ID          string               `json:"id"`
		Name        string               `json:"name"`
		Model       string               `json:"model"`
		Profile     throttle.Profile     `json:"profile"`
		Performance throttle.Performance `json:"performance"`
		Calibration *speedCalibration    `json:"calibration,omitempty"`
		Consist     *struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"consist,omitempty"`
		Trim     int  `json:"trim,omitempty"`
		Reversed bool `json:"reversed,omitempty"`
	} `json:"locomotive"`
	Checks []benchCheck `json:"checks"`
}

func (r commissionReport) valid(id string) bool {
	l := r.Locomotive
	if r.Format != "railruntime.simulated-commissioning.v1" || !r.Simulated || r.Timestamp.IsZero() || r.Slot == nil || *r.Slot < 0 || *r.Slot > 3 ||
		l.ID != id || strings.TrimSpace(l.Name) == "" || len(l.Name) > 200 || len(l.Model) > 320 || l.Trim < -20 || l.Trim > 20 ||
		l.Profile.Validate() != nil || l.Performance.Validate() != nil || (l.Calibration != nil && !l.Calibration.valid()) {
		return false
	}
	counts := map[string]int{}
	for _, c := range r.Checks {
		if c.Passed == nil || strings.TrimSpace(c.Detail) == "" || len(c.Detail) > 512 || strings.ContainsRune(c.Detail, 0) {
			return false
		}
		counts[c.Stage]++
	}
	// The runner stops immediately if its initial claim fails.
	if len(r.Checks) == 1 {
		return counts["Pairing"] == 1 && !*r.Checks[0].Passed
	}
	speeds := 2
	for _, point := range []int{1, 25, 50, 75} {
		if l.Performance.Maximum > point {
			speeds += 2
		}
	}
	return len(counts) == 5 && counts["Pairing"] == 1 && counts["Functions"] == 8 && counts["Direction"] == 1 && counts["Speed calibration"] == speeds && counts["Safety"] == 4
}

type commissionRecord struct {
	ID         string           `json:"id"`
	ImportedBy string           `json:"importedBy"`
	ImportedAt time.Time        `json:"importedAt"`
	Report     commissionReport `json:"report"`
	Changed    []string         `json:"changed"`
}

func commissionRoutes(mux *http.ServeMux, s roster.Store) {
	mux.HandleFunc("GET /api/commissioning", func(w http.ResponseWriter, r *http.Request) { fleetReadiness(s, w, r) })
	const path = "/api/equipment/{id}/commissioning"
	mux.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
		var report commissionReport
		if !decode(w, r, &report) {
			return
		}
		id := r.PathValue("id")
		if !report.valid(id) {
			send(w, 400, "Choose a complete simulated bench report exported for this locomotive.")
			return
		}
		report.Timestamp = report.Timestamp.UTC()
		data, err := json.Marshal(report)
		if err != nil || strings.Contains(string(data), `\u0000`) {
			send(w, 400, "Invalid bench report.")
			return
		}
		digest := sha256.Sum256(data)
		tag, err := s.DB.Exec(r.Context(), `INSERT INTO simulated_commissioning(equipment_id,report,fingerprint,imported_by)
 SELECT id,$2,$3,$4 FROM equipment WHERE id::text=$1 AND kind='Locomotive' ON CONFLICT DO NOTHING`, id, data, digest[:], activity.Actor(r.Context()))
		if err == nil && tag.RowsAffected() == 0 {
			send(w, 409, "Report already imported or locomotive unavailable.")
			return
		}
		result(w, 201, "Report imported", err)
	})
	mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
		before := int64(1<<63 - 1)
		if v := r.URL.Query().Get("before"); v != "" {
			n, err := strconv.ParseInt(v, 10, 64)
			if err != nil || n <= 0 {
				send(w, 400, "Invalid history cursor.")
				return
			}
			before = n
		}
		var e fleetEntry
		err := s.DB.QueryRow(r.Context(), `SELECT id::text,throttle_profile,throttle_performance,speed_calibration FROM equipment WHERE id::text=$1 AND kind='Locomotive'`, r.PathValue("id")).Scan(&e.ID, &e.Profile, &e.Performance, &e.Calibration)
		if errors.Is(err, pgx.ErrNoRows) {
			send(w, 404, "Locomotive unavailable.")
			return
		}
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		rows, err := s.DB.Query(r.Context(), `SELECT id::text,imported_by,imported_at,report FROM simulated_commissioning h WHERE equipment_id=$1 AND h.id<$2 ORDER BY h.id DESC LIMIT 11`, e.ID, before)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer rows.Close()
		records := []commissionRecord{}
		more := false
		for rows.Next() {
			if len(records) == 10 {
				more = true
				break
			}
			var rec commissionRecord
			if err := rows.Scan(&rec.ID, &rec.ImportedBy, &rec.ImportedAt, &rec.Report); err != nil {
				result(w, 200, nil, err)
				return
			}
			rec.Changed = reportChanges(e, rec.Report)
			records = append(records, rec)
		}
		result(w, 200, map[string]any{"records": records, "more": more}, rows.Err())
	})
}

func reportChanges(e fleetEntry, report commissionReport) []string {
	changed := []string{}
	if e.Profile == nil {
		e.Profile = throttle.DefaultProfile()
	}
	if e.Performance == nil {
		p := throttle.DefaultPerformance()
		e.Performance = &p
	}
	l := report.Locomotive
	if !reflect.DeepEqual(l.Profile, e.Profile) {
		changed = append(changed, "functions")
	}
	if l.Performance != *e.Performance {
		changed = append(changed, "performance")
	}
	if !reflect.DeepEqual(l.Calibration, e.Calibration) {
		changed = append(changed, "speed calibration")
	}

	return changed
}
