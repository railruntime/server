// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

type benchCheck struct {
	ID       string `json:"id,omitempty"`
	Expected *int   `json:"expected,omitempty"`
	Actual   *int   `json:"actual,omitempty"`
	Stage    string `json:"stage"`
	Passed   *bool  `json:"passed"`
	Detail   string `json:"detail"`
}

const reportVersion = "railruntime.simulated-commissioning.v2"

type commissionReport struct {
	Suite           string    `json:"suite,omitempty"`
	WireVersion     int       `json:"wireVersion,omitempty"`
	SimulatorID     string    `json:"simulatorId,omitempty"`
	ConfigurationID string    `json:"configurationId,omitempty"`
	Format          string    `json:"format"`
	Simulated       bool      `json:"simulated"`
	Timestamp       time.Time `json:"timestamp"`
	Slot            *int      `json:"slot"`
	Locomotive      struct {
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
	if r.Format != reportVersion || r.Suite != "host-2" || r.WireVersion != 1 || !r.Simulated || r.Timestamp.IsZero() || r.Slot == nil || *r.Slot < 0 || *r.Slot > 3 ||
		l.ID != id || strings.TrimSpace(l.Name) == "" || len(l.Name) > 200 || len(l.Model) > 320 || l.Trim < -20 || l.Trim > 20 ||
		l.Profile.Validate() != nil || l.Performance.Validate() != nil || (l.Calibration != nil && !l.Calibration.Valid()) {
		return false
	}
	if digest, err := hex.DecodeString(r.SimulatorID); err != nil || len(digest) != sha256.Size || r.ConfigurationID != r.configurationID() {
		return false
	}
	required := map[string]string{"pairing.claim": "Pairing"}
	if len(r.Checks) != 1 {
		required["direction.sequence"] = "Direction"
		for _, name := range []string{"cab_stop", "local_stop", "trip_clear", "watchdog"} {
			required["safety."+name] = "Safety"
		}
		for i := 0; i < 8; i++ {
			required["function.f"+strconv.Itoa(i)] = "Functions"
		}
		for _, point := range []int{1, 25, 50, 75, 100} {
			step := min(point, l.Performance.Maximum) * 10
			for _, d := range []int{step, -step} {
				required["speed."+strconv.Itoa(d)] = "Speed calibration"
			}
			if point >= l.Performance.Maximum {
				break
			}
		}
	}
	details := map[string]bool{}
	for _, c := range r.Checks {
		stage, ok := required[c.ID]
		if !ok || stage != c.Stage || c.Passed == nil || strings.TrimSpace(c.Detail) == "" || len(c.Detail) > 512 || strings.ContainsRune(c.Detail, 0) {
			return false
		}
		observation := stage + "\x00" + strings.TrimSpace(c.Detail)
		if details[observation] {
			return false
		}
		details[observation] = true
		delete(required, c.ID)
		if stage == "Pairing" && *c.Passed != (len(r.Checks) > 1) {
			return false
		}
		if stage != "Speed calibration" {
			if c.Expected != nil || c.Actual != nil {
				return false
			}
			continue
		}
		demand, _ := strconv.Atoi(strings.TrimPrefix(c.ID, "speed."))
		sign := 1
		if demand < 0 {
			sign = -1
		}
		expected := sign * l.Calibration.TargetTenths(sign*demand/10, l.Performance.Maximum, sign < 0)
		if c.Expected == nil || *c.Expected != expected || c.Actual == nil || *c.Actual < -1000 || *c.Actual > 1000 || (*c.Passed && *c.Actual != expected) {
			return false
		}
	}
	return len(required) == 0
}

// Canonical sorted JSON matches the bench. Exclude names and consist mounting,
// which the isolated runner does not use.
func (r commissionReport) configurationID() string {
	l := r.Locomotive
	data, _ := json.Marshal(bench.Configuration{Profile: l.Profile, Performance: &l.Performance, Calibration: l.Calibration})
	var fields map[string]any
	if json.Unmarshal(data, &fields) != nil {
		return ""
	}
	var buf bytes.Buffer
	encoder := json.NewEncoder(&buf)
	encoder.SetEscapeHTML(false)
	if encoder.Encode(fields) != nil {
		return ""
	}
	hash := sha256.Sum256(bytes.TrimSuffix(buf.Bytes(), []byte("\n")))
	return hex.EncodeToString(hash[:])
}

type commissionRecord struct {
	ClockError bool             `json:"clockError"`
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
		received := time.Now().UTC().Truncate(time.Microsecond)
		if report.Timestamp.After(received) {
			send(w, 400, "Run time is ahead of the server. Check both clocks before importing.")
			return
		}
		if report.Format != reportVersion {
			send(w, 400, "Run commissioning again with the updated v2 bench.")
			return
		}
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
		tag, err := s.DB.Exec(r.Context(), `INSERT INTO simulated_commissioning(equipment_id,report,fingerprint,imported_by,imported_at)
 SELECT id,$2,$3,$4,$5 FROM equipment WHERE id::text=$1 AND kind='Locomotive' ON CONFLICT DO NOTHING`, id, data, digest[:], activity.Actor(r.Context()), received)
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
			rec.ClockError = rec.Report.Timestamp.After(rec.ImportedAt)
			rec.Changed = reportChanges(e, rec.Report)
			records = append(records, rec)
		}
		result(w, 200, map[string]any{"records": records, "more": more}, rows.Err())
	})
}

func reportChanges(e fleetEntry, report commissionReport) []string {
	changed := []string{}
	e.SetDefaults()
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
