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
	if r.Method == "POST" {
		if t.ID != "" || t.Revision != 0 {
			send(w, 400, "New templates cannot specify a revision or ID.")
			return
		}
	} else if t.ID == "" || t.Revision < 1 {
		send(w, 400, "Select a saved template and revision.")
		return
	}
	if r.Method != "DELETE" {
		t.Name = strings.TrimSpace(t.Name)
		if t.Name == "" || utf8.RuneCountInString(t.Name) > 48 || strings.IndexFunc(t.Name, unicode.IsControl) >= 0 {
			send(w, 400, "Use 1–48 printable characters for the template name.")
			return
		}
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
