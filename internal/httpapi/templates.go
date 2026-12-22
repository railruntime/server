// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"errors"
	"net/http"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/internal/throttle"
)

// The library stores snapshots only. Applying one goes through the existing
// stopped-locomotive editor, with its ownership and revision checks.
func functionTemplates(store roster.Store, w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	library := throttle.Presets()
	switch r.Method {
	case "GET":
		rows, err := store.DB.Query(ctx, "SELECT id::text,revision,name,profile FROM function_template ORDER BY lower(name)")
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer rows.Close()
		for rows.Next() {
			var t throttle.Template
			if err := rows.Scan(&t.ID, &t.Revision, &t.Name, &t.Profile); err != nil {
				result(w, 200, nil, err)
				return
			}
			library = append(library, t)
		}
		result(w, 200, library, rows.Err())
		return
	case "POST", "PUT", "DELETE":
	default:
		w.Header().Set("Allow", "GET, POST, PUT, DELETE")
		send(w, 405, "Unsupported method.")
		return
	}
	var t throttle.Template
	if !decode(w, r, &t) {
		return
	}
	if !templateMetadata(w, r.Method, t.ID, t.Revision, &t.Name) {
		return
	}
	if r.Method != "DELETE" {
		for _, preset := range library {
			if strings.EqualFold(t.Name, preset.Name) {
				send(w, 409, "Choose a name other than a built-in preset.")
				return
			}
		}
		if err := t.Profile.Validate(); err != nil {
			send(w, 400, err.Error())
			return
		}
	}
	var err error
	status := 200
	switch r.Method {
	case "POST":
		status = 201
		err = store.DB.QueryRow(ctx, "INSERT INTO function_template(name,profile) VALUES ($1,$2) RETURNING id::text,revision", t.Name, t.Profile).Scan(&t.ID, &t.Revision)
	case "PUT":
		err = store.DB.QueryRow(ctx, "UPDATE function_template SET name=$3,profile=$4,revision=revision+1 WHERE id::text=$1 AND revision=$2 RETURNING revision", t.ID, t.Revision, t.Name, t.Profile).Scan(&t.Revision)
	case "DELETE":
		err = store.DB.QueryRow(ctx, "DELETE FROM function_template WHERE id::text=$1 AND revision=$2 RETURNING name", t.ID, t.Revision).Scan(&t.Name)
	}
	templateResult(w, status, t, err)
}

func templateResult(w http.ResponseWriter, status int, t any, err error) {
	var dbErr *pgconn.PgError
	if errors.Is(err, pgx.ErrNoRows) {
		send(w, 409, "Template changed or removed. Refresh the library.")
		return
	}
	if errors.As(err, &dbErr) && dbErr.Code == "23505" {
		send(w, 409, "That template name is already in use.")
		return
	}
	result(w, status, t, err)
}

func drivingTemplates(store roster.Store, w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	library := throttle.LocomotivePresets()
	switch r.Method {
	case "GET":
		rows, err := store.DB.Query(ctx, "SELECT id::text,revision,name,performance,profile FROM driving_template ORDER BY lower(name)")
		if err != nil {
			result(w, 200, nil, err)
			return
		}
		defer rows.Close()
		for rows.Next() {
			var t throttle.DrivingTemplate
			if err := rows.Scan(&t.ID, &t.Revision, &t.Name, &t.Performance, &t.Profile); err != nil {
				result(w, 200, nil, err)
				return
			}
			library = append(library, t)
		}
		result(w, 200, library, rows.Err())
		return
	case "POST", "PUT", "DELETE":
	default:
		w.Header().Set("Allow", "GET, POST, PUT, DELETE")
		send(w, 405, "Unsupported method.")
		return
	}
	var t throttle.DrivingTemplate
	if !decode(w, r, &t) {
		return
	}
	if !templateMetadata(w, r.Method, t.ID, t.Revision, &t.Name) {
		return
	}
	if r.Method == "DELETE" {
		err := store.DB.QueryRow(ctx, "DELETE FROM driving_template WHERE id::text=$1 AND revision=$2 RETURNING name", t.ID, t.Revision).Scan(&t.Name)
		templateResult(w, 200, "Removed", err)
		return
	}
	for _, preset := range library {
		if strings.EqualFold(t.Name, preset.Name) {
			send(w, 409, "Choose a name other than a built-in preset.")
			return
		}
	}
	if err := t.Performance.Validate(); err != nil {
		send(w, 400, err.Error())
		return
	}
	var profile any
	if t.Profile != nil {
		profile = t.Profile
		if err := t.Profile.Validate(); err != nil {
			send(w, 400, err.Error())
			return
		}
	}
	if r.Method == "POST" {
		err := store.DB.QueryRow(ctx, "INSERT INTO driving_template(name,performance,profile) VALUES ($1,$2,$3) RETURNING id::text,revision", t.Name, t.Performance, profile).Scan(&t.ID, &t.Revision)
		templateResult(w, 201, t, err)
		return
	}
	// Keep a performance-only replacement from accidentally erasing the slots.
	err := store.DB.QueryRow(ctx, `UPDATE driving_template SET name=$3,performance=$4,profile=$5,revision=revision+1
 WHERE id::text=$1 AND revision=$2 AND (profile IS NULL)=($5::jsonb IS NULL) RETURNING revision`, t.ID, t.Revision, t.Name, t.Performance, profile).Scan(&t.Revision)
	templateResult(w, 200, t, err)
}

func validTemplateName(name string) bool {
	return name != "" && utf8.RuneCountInString(name) <= 48 && strings.IndexFunc(name, unicode.IsControl) < 0
}

func templateMetadata(w http.ResponseWriter, method, id string, revision int, name *string) bool {
	if method == "POST" {
		if id != "" || revision != 0 {
			send(w, 400, "New templates cannot specify a revision or ID.")
			return false
		}
	} else if id == "" || revision < 1 || strings.HasPrefix(id, "preset:") {
		send(w, 400, "Select a saved template and revision.")
		return false
	}
	if method != "DELETE" {
		*name = strings.TrimSpace(*name)
		if !validTemplateName(*name) {
			send(w, 400, "Use 1–48 printable characters for the template name.")
			return false
		}
	}
	return true
}
