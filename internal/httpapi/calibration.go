// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/roster"
)

type speedCalibration struct {
	Curve   []int `json:"curve"`
	Minimum int   `json:"minimum"`
	Forward int   `json:"forward"`
	Reverse int   `json:"reverse"`
}

func (c speedCalibration) valid() bool {
	if len(c.Curve) != 4 || c.Minimum < 0 || c.Minimum > 25 || c.Forward < -20 || c.Forward > 20 || c.Reverse < -20 || c.Reverse > 20 {
		return false
	}
	last := 1
	for _, v := range c.Curve {
		if v < last || v > 100 {
			return false
		}
		last = v
	}
	return true
}

type matchingUnit struct {
	ID          string           `json:"id"`
	Revision    int64            `json:"revision"`
	Maximum     int              `json:"maximum"`
	Calibration speedCalibration `json:"calibration"`
}

func calibrationRoutes(mux *http.ServeMux, store roster.Store) {
	mux.HandleFunc("GET /api/speed-calibration", func(w http.ResponseWriter, r *http.Request) {
		rows, err := store.DB.Query(r.Context(), `SELECT id::text,calibration_revision,coalesce((throttle_performance->>'maximum')::int,100),speed_calibration FROM equipment WHERE kind='Locomotive' AND NOT out_of_service`)
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer rows.Close()
		units := []matchingUnit{}
		for rows.Next() {
			var u matchingUnit
			var c *speedCalibration
			if err := rows.Scan(&u.ID, &u.Revision, &u.Maximum, &c); err != nil {
				result(w, 200, nil, err)
				return
			}
			if c == nil {
				c = &speedCalibration{Curve: []int{25, 50, 75, 100}}
			}
			u.Calibration = *c
			units = append(units, u)
		}
		result(w, 200, units, rows.Err())
	})
	mux.HandleFunc("PUT /api/speed-calibration/{id}", func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Revision    int64            `json:"revision"`
			Calibration speedCalibration `json:"calibration"`
		}
		if !decode(w, r, &input) {
			return
		}
		if !input.Calibration.valid() {
			send(w, 400, "Use four nondecreasing curve values from 1 to 100, minimum 0–25 and direction adjustments −20 to +20.")
			return
		}
		var revision int64
		err := store.DB.QueryRow(r.Context(), `UPDATE equipment SET speed_calibration=$1, calibration_revision=calibration_revision+1
 WHERE id::text=$2 AND kind='Locomotive' AND NOT out_of_service AND calibration_revision=$3 RETURNING calibration_revision`, input.Calibration, r.PathValue("id"), input.Revision).Scan(&revision)
		if errors.Is(err, pgx.ErrNoRows) {
			send(w, 409, "Calibration changed or locomotive unavailable. Reload before saving.")
			return
		}
		result(w, 200, revision, err)
	})
}
