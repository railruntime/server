// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"context"
	"errors"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/railruntime/server/internal/activity"
)

type Site struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Revision int64  `json:"revision"`
}
type Network struct {
	EconomyID string `json:"economyId"`
	ID        string `json:"id"`
	SiteID    string `json:"siteId"`
	Name      string `json:"name"`
	X         int    `json:"x"`
	Y         int    `json:"y"`
	Revision  int64  `json:"revision"`
}

func siteError(err error) error {
	var db *pgconn.PgError
	if errors.Is(err, pgx.ErrNoRows) {
		return Conflict("This entry changed. Refresh and try again.")
	}
	if errors.As(err, &db) {
		switch db.Code {
		case "23505":
			return Conflict("That name is already in use here.")
		case "23503":
			return Conflict("Choose an existing site.")
		}
	}
	return err
}
func placeName(s string) bool {
	return s != "" && valid(s, 80) && strings.IndexFunc(s, unicode.IsControl) < 0
}
func (s Store) SaveSite(ctx context.Context, id string, v Site) (Site, error) {
	v.Name = strings.TrimSpace(v.Name)
	if !placeName(v.Name) {
		return v, Invalid("Enter a site name up to 80 characters.")
	}
	var row pgx.Row
	if id == "" {
		row = activity.Row(ctx, s.DB, "INSERT INTO site(name) VALUES($1) RETURNING id,revision", v.Name)
	} else {
		row = activity.Row(ctx, s.DB, "UPDATE site SET name=$1,revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING id,revision", v.Name, id, v.Revision)
	}
	err := row.Scan(&v.ID, &v.Revision)
	return v, siteError(err)
}
func (s Store) SaveNetwork(ctx context.Context, id string, v Network) (Network, error) {
	v.Name = strings.TrimSpace(v.Name)
	if !placeName(v.Name) || v.SiteID == "" || v.X < 0 || v.Y < 0 || v.X > 50000 || v.Y > 50000 {
		return v, Invalid("Choose a site, a layout name up to 80 characters and offsets from 0 to 50,000 inches.")
	}
	var row pgx.Row
	if id == "" {
		row = activity.Row(ctx, s.DB, "INSERT INTO track_layout(site_id,name,origin_x,origin_y) VALUES($1,$2,$3,$4) RETURNING id,revision,coalesce(economy_id,'')", v.SiteID, v.Name, v.X, v.Y)
	} else {
		row = activity.Row(ctx, s.DB, "UPDATE track_layout SET site_id=$1,name=$2,origin_x=$3,origin_y=$4,revision=revision+1 WHERE id=$5 AND revision=$6 RETURNING id,revision,coalesce(economy_id,'')", v.SiteID, v.Name, v.X, v.Y, id, v.Revision)
	}
	err := row.Scan(&v.ID, &v.Revision, &v.EconomyID)
	return v, siteError(err)
}
