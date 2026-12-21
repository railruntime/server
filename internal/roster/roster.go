package roster

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct{ DB *pgxpool.Pool }
type Railroad struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type Equipment struct {
	ID string `json:"id"`
	Fields
}
type Fields struct {
	ReportingMark  string `json:"reportingMark"`
	Manufacturer   string `json:"manufacturer"`
	Classification string `json:"classification"`
	Notes          string `json:"notes"`
	Kind           string `json:"kind"`
	Number         string `json:"roadNumber"`
}
type Roster struct {
	Railroad  *Railroad   `json:"railroad"`
	Equipment []Equipment `json:"equipment"`
}

var ErrExists = errors.New("A railroad already exists. Reload to view it.")
var ErrMissing = errors.New("Create a railroad first.")

type Invalid string

func (e Invalid) Error() string { return string(e) }

func valid(s string, max int) bool {
	return s != "" && utf8.RuneCountInString(s) <= max && !strings.ContainsRune(s, 0)
}
func (s Store) Read(ctx context.Context) (Roster, error) {
	out := Roster{Equipment: []Equipment{}}
	var r Railroad
	err := s.DB.QueryRow(ctx, "SELECT id,name FROM railroad").Scan(&r.ID, &r.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Railroad = &r
	rows, err := s.DB.Query(ctx, "SELECT id,kind,road_number,reporting_mark,manufacturer,classification,notes FROM equipment WHERE railroad_id=$1 ORDER BY created_at DESC,id", r.ID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var e Equipment
		if err := rows.Scan(&e.ID, &e.Kind, &e.Number, &e.ReportingMark, &e.Manufacturer, &e.Classification, &e.Notes); err != nil {
			return out, err
		}
		out.Equipment = append(out.Equipment, e)
	}
	return out, rows.Err()
}
func (s Store) Create(ctx context.Context, name string) (Railroad, error) {
	r := Railroad{Name: strings.TrimSpace(name)}
	if !valid(r.Name, 100) {
		return r, Invalid("Enter a railroad name of 1–100 characters.")
	}
	err := s.DB.QueryRow(ctx, "INSERT INTO railroad(name) VALUES ($1) ON CONFLICT(singleton) DO NOTHING RETURNING id", r.Name).Scan(&r.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, ErrExists
	}
	return r, err
}
func equipment(fields Fields) (Equipment, error) {
	e := Equipment{Fields: fields}
	e.Kind = strings.TrimSpace(e.Kind)
	e.Number = strings.TrimSpace(e.Number)
	for _, f := range []struct {
		value *string
		max   int
		name  string
	}{
		{&e.ReportingMark, 16, "Reporting mark"}, {&e.Manufacturer, 100, "Manufacturer"},
		{&e.Classification, 80, "Classification"}, {&e.Notes, 2000, "Notes"},
	} {
		*f.value = strings.TrimSpace(*f.value)
		if *f.value != "" && !valid(*f.value, f.max) {
			return e, Invalid(fmt.Sprintf("%s must be at most %d characters and contain no null bytes.", f.name, f.max))
		}
	}
	if !valid(e.Kind, 48) {
		return e, Invalid("Enter an equipment type of 1–48 characters.")
	}
	if !valid(e.Number, 32) {
		return e, Invalid("Enter a road number of 1–32 characters.")
	}
	return e, nil
}
func (s Store) Add(ctx context.Context, fields Fields) (Equipment, error) {
	e, err := equipment(fields)
	if err != nil {
		return e, err
	}
	err = s.DB.QueryRow(ctx, "INSERT INTO equipment(railroad_id,kind,road_number,reporting_mark,manufacturer,classification,notes) SELECT id,$1,$2,$3,$4,$5,$6 FROM railroad RETURNING id", e.Kind, e.Number, e.ReportingMark, e.Manufacturer, e.Classification, e.Notes).Scan(&e.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return e, ErrMissing
	}
	return e, err
}

var ErrNotFound = errors.New("Equipment no longer exists. Reload the roster.")

func (s Store) Update(ctx context.Context, id string, fields Fields) (Equipment, error) {
	e, err := equipment(fields)
	if err != nil {
		return e, err
	}
	err = s.DB.QueryRow(ctx, "UPDATE equipment SET kind=$2,road_number=$3, reporting_mark=$4,manufacturer=$5,classification=$6,notes=$7 WHERE id::text=$1 RETURNING id", id, e.Kind, e.Number, e.ReportingMark, e.Manufacturer, e.Classification, e.Notes).Scan(&e.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return e, ErrNotFound
	}
	return e, err
}

func (s Store) Delete(ctx context.Context, id string) error {
	tag, err := s.DB.Exec(ctx, "DELETE FROM equipment WHERE id::text=$1", id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
