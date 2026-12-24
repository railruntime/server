// Package layout describes the single local railroad and manual observations.
// Track links are descriptive. They never grant movement authority.
package layout

import (
	"context"
	"errors"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/economy"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	DB       *pgxpool.Pool
	LayoutID string
}
type Location struct {
	CarLimit    int      `json:"carLimit"`
	LoadSpots   []string `json:"loadSpots"`
	UnloadSpots []string `json:"unloadSpots"`
	LayoutID    string   `json:"layoutId"`
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Kind        string   `json:"kind"`
	X           int      `json:"x"`
	Y           int      `json:"y"`
}

var trackColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

type Track struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	A    string `json:"a"`
	B    string `json:"b"`
	// Omitted display fields preserve existing values on PUT.
	Color     *string `json:"color,omitempty"`
	Bend      *int    `json:"bend,omitempty"`
	ShowLabel *bool   `json:"showLabel,omitempty"`
}
type Position struct {
	EquipmentID string `json:"equipmentId"`
	LocationID  string `json:"locationId"`
	Revision    int64  `json:"revision"`
}
type Movement struct {
	RecordedBy  string    `json:"recordedBy"`
	ConsistName string    `json:"consistName"`
	BatchID     string    `json:"batchId"`
	Seq         int64     `json:"seq"`
	EquipmentID string    `json:"equipmentId"`
	Label       string    `json:"label"`
	Origin      string    `json:"origin"`
	Destination string    `json:"destination"`
	Source      string    `json:"source"`
	Note        string    `json:"note"`
	RecordedAt  time.Time `json:"recordedAt"`
}
type Map struct {
	Economies   []economy.Definition `json:"economies"`
	Sites       []Site               `json:"sites"`
	Layouts     []Network            `json:"layouts"`
	Commodities []Commodity          `json:"commodities"`
	Industries  []Industry           `json:"industries"`
	Consists    []Consist            `json:"consists"`
	Locations   []Location           `json:"locations"`
	Tracks      []Track              `json:"tracks"`
	Positions   []Position           `json:"positions"`
}
type Move struct {
	RFIDPassageID string  `json:"rfidPassageId,omitempty"`
	EquipmentID   string  `json:"equipmentId"`
	Destination   *string `json:"destination"`
	Revision      *int64  `json:"revision"`
	Note          string  `json:"note"`
}

type Invalid string

func (e Invalid) Error() string { return string(e) }

type Conflict string

func (e Conflict) Error() string { return string(e) }

var Missing = errors.New("Record not found. Refresh the layout.")

func rows[T any](ctx context.Context, q pgx.Tx, sql string, args ...any) ([]T, error) {
	r, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(r, pgx.RowToStructByPos[T])
}
func (s Store) Read(ctx context.Context) (m Map, err error) {
	err = pgx.BeginTxFunc(ctx, s.DB, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		var e error
		m.Economies, e = rows[economy.Definition](ctx, tx, "SELECT economy_id,name,name_revision FROM simulation ORDER BY lower(name)")
		if e != nil {
			return e
		}
		m.Sites, e = rows[Site](ctx, tx, "SELECT id,name,revision FROM site ORDER BY lower(name)")
		if e != nil {
			return e
		}
		m.Layouts, e = rows[Network](ctx, tx, "SELECT coalesce(economy_id,''),id,site_id,name,origin_x,origin_y,revision FROM track_layout ORDER BY lower(name),id")
		if e != nil {
			return e
		}
		m.Locations, e = rows[Location](ctx, tx, "SELECT car_limit,load_spots,unload_spots,layout_id,id,name,kind,coalesce(x,0),coalesce(y,0) FROM location ORDER BY lower(name)")
		if e != nil {
			return e
		}
		m.Tracks, e = rows[Track](ctx, tx, "SELECT id,name,a,b,color,bend,show_label FROM track ORDER BY name,id")
		if e != nil {
			return e
		}
		m.Consists, e = rows[Consist](ctx, tx, `SELECT c.id,c.name,array_agg(m.equipment_id::text ORDER BY m.ordinal),c.revision,c.drive
 FROM consist c JOIN consist_member m ON c.id=m.consist_id GROUP BY c.id ORDER BY lower(c.name)`)
		if e != nil {
			return e
		}
		m.Commodities, e = rows[Commodity](ctx, tx, "SELECT unit,id,name,revision FROM commodity ORDER BY lower(name)")
		if e != nil {
			return e
		}
		m.Industries, e = rows[Industry](ctx, tx, industryQuery)
		if e != nil {
			return e
		}
		m.Positions, e = rows[Position](ctx, tx, "SELECT id,coalesce(location_id::text,''),revision FROM equipment")
		return e
	})
	return
}

func valid(s string, n int) bool {
	return utf8.RuneCountInString(s) <= n && !strings.ContainsRune(s, 0)
}
func check(err error) error {
	var db *pgconn.PgError
	if errors.As(err, &db) {
		switch db.Code {
		case "P7001":
			return Conflict("Finish loading or unloading before recording this move.")
		case "23505":
			return Conflict("That location name, grid position or track already exists.")
		case "23503":
			if strings.HasPrefix(db.ConstraintName, "transfer_link_") {
				return Conflict("Remove the transfer connection before deleting this terminal.")
			}
			if db.ConstraintName == "industry_location_id_fkey" {
				return Conflict("Move or remove the industries at this location first.")
			}
			return Conflict("Check the endpoints. Remove connected tracks and relocate equipment before deleting a location.")
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return Missing
	}
	return err
}
func (s Store) SaveLocation(ctx context.Context, id string, l Location) (Location, error) {
	l.LayoutID = s.LayoutID
	l.Name = strings.TrimSpace(l.Name)
	l.Kind = strings.TrimSpace(l.Kind)
	if l.Name == "" || strings.EqualFold(l.Name, "Unknown") || !valid(l.Name, 80) || l.Kind == "" || !valid(l.Kind, 40) || ((l.X != 0 || l.Y != 0) && (l.X < 1 || l.X > 100 || l.Y < 1 || l.Y > 100)) {
		return l, Invalid("Enter a location name other than Unknown and a valid type.")
	}
	if l.CarLimit < 0 || l.CarLimit > 9999 {
		return l, Invalid("Use a car limit from 0 to 9999.")
	}
	names := map[string]string{}
	for _, list := range []*[]string{&l.LoadSpots, &l.UnloadSpots} {
		if *list == nil {
			*list = []string{}
		}
		if len(*list) > 100 {
			return l, Invalid("Use up to 100 spots per handling direction.")
		}
		seen := map[string]bool{}
		for i, value := range *list {
			name := strings.TrimSpace(value)
			key := strings.ToLower(name)
			if name == "" || !valid(name, 60) || strings.ContainsAny(name, ",\r\n") || seen[key] || (names[key] != "" && names[key] != name) {
				return l, Invalid("Use unique spot names up to 60 characters. Spell shared spots identically.")
			}
			seen[key] = true
			names[key] = name
			(*list)[i] = name
		}
	}
	err := activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		if id == "" {
			return tx.QueryRow(ctx, `INSERT INTO location(layout_id,railroad_id,name,kind,x,y,car_limit,load_spots,unload_spots)
 SELECT $5,id,$1,$2,nullif($3::integer,0),nullif($4::integer,0),$6,$7,$8 FROM railroad RETURNING id`, l.Name, l.Kind, l.X, l.Y, s.LayoutID, l.CarLimit, l.LoadSpots, l.UnloadSpots).Scan(&l.ID)
		}
		// Starting handling locks this location too. Never retire a spot in use.
		if e := tx.QueryRow(ctx, `UPDATE location SET name=$2,kind=$3,x=nullif($4::integer,0),y=nullif($5::integer,0),
 car_limit=$7,load_spots=$8,unload_spots=$9 WHERE id::text=$1 AND layout_id=$6 RETURNING id`, id, l.Name, l.Kind, l.X, l.Y, s.LayoutID, l.CarLimit, l.LoadSpots, l.UnloadSpots).Scan(&l.ID); e != nil {
			return e
		}
		var retired bool
		if e := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM freight WHERE spot_location=$1 AND
 ((stage='loading' AND NOT spot=ANY($2::text[])) OR (stage='unloading' AND NOT spot=ANY($3::text[]))))`, id, l.LoadSpots, l.UnloadSpots).Scan(&retired); e != nil {
			return e
		}
		if retired {
			return Conflict("Finish handling before removing or renaming a busy spot.")
		}
		return nil
	})
	return l, check(err)
}
func (s Store) SaveTrack(ctx context.Context, id string, t Track) (Track, error) {
	t.Name = strings.TrimSpace(t.Name)
	if t.A == "" || t.B == "" || t.A == t.B || !valid(t.Name, 80) {
		return t, Invalid("Choose two different endpoints and a track name up to 80 characters.")
	}
	if t.Color != nil && !trackColor.MatchString(*t.Color) {
		return t, Invalid("Use a six-digit hex track color such as #384452.")
	}
	if t.Bend != nil && (*t.Bend < -100 || *t.Bend > 100) {
		return t, Invalid("Track bend must be between -100 and 100.")
	}
	args := []any{t.Name, t.A, t.B, t.Color, t.Bend, t.ShowLabel, s.LayoutID}
	query := `INSERT INTO track(name,a,b,color,bend,show_label)
 SELECT $1,a.id,b.id,coalesce($4::text,'#384452'),coalesce($5::smallint,0),coalesce($6::boolean,false)
 FROM location a JOIN location b USING(railroad_id,layout_id)
 WHERE a.id::text=$2 AND b.id::text=$3 AND a.layout_id=$7 RETURNING id,color,bend,show_label`
	if id != "" {
		args = append(args, id)
		query = `UPDATE track SET name=$1,a=l.id,b=r.id,color=coalesce($4,color),bend=coalesce($5,bend),show_label=coalesce($6,show_label)
 FROM location l JOIN location r USING(railroad_id,layout_id)
 WHERE l.id::text=$2 AND r.id::text=$3 AND l.layout_id=$7 AND track.id::text=$8 AND track.a IN (SELECT id FROM location WHERE layout_id=$7) RETURNING track.id,color,bend,show_label`
	}
	err := activity.Row(ctx, s.DB, query, args...).Scan(&t.ID, &t.Color, &t.Bend, &t.ShowLabel)
	return t, check(err)
}
func (s Store) Delete(ctx context.Context, id string, track bool) error {
	sql := "DELETE FROM location WHERE id::text=$1 AND layout_id=$2"
	if track {
		sql = "DELETE FROM track WHERE id::text=$1 AND a IN (SELECT id FROM location WHERE layout_id=$2)"
	}
	tag, err := activity.Exec(ctx, s.DB, sql, id, s.LayoutID)
	if err != nil {
		return check(err)
	}
	if tag.RowsAffected() == 0 {
		return Missing
	}
	return nil
}

func (s Store) Record(ctx context.Context, in Move, actor string) error {
	in.Note = strings.TrimSpace(in.Note)
	if in.EquipmentID == "" || in.Destination == nil || in.Revision == nil || !valid(in.Note, 500) {
		return Invalid("Equipment, destination and current revision are required. Notes can be up to 500 characters.")
	}
	return activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		var current, label, origin, destination string
		var revision int64
		err := tx.QueryRow(ctx, `SELECT coalesce(e.location_id::text,''),e.revision,
 concat_ws(' ',e.kind,nullif(e.reporting_mark,''),e.road_number),coalesce(l.name,'Unknown')
 FROM equipment e LEFT JOIN location l ON l.id=e.location_id WHERE e.id::text=$1 FOR UPDATE OF e`, in.EquipmentID).Scan(&current, &revision, &label, &origin)
		if err != nil {
			return check(err)
		}
		var assigned bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM consist_member WHERE equipment_id=$1)", in.EquipmentID).Scan(&assigned); err != nil {
			return err
		}
		if assigned {
			return Conflict("Move the whole consist or detach this member first.")
		}
		if revision != *in.Revision {
			return Conflict("Another move was recorded. Refresh before continuing.")
		}
		if current == *in.Destination {
			return Invalid("Choose a different location.")
		}
		if in.RFIDPassageID != "" {
			var checkpoint string
			err = tx.QueryRow(ctx, `SELECT checkpoint FROM rfid_latest
 WHERE equipment_id=$1 AND passage_id::text=$2 AND location_id::text=$3
 AND NOT superseded AND NOT conflicting`, in.EquipmentID, in.RFIDPassageID, *in.Destination).Scan(&checkpoint)
			if errors.Is(err, pgx.ErrNoRows) {
				return Conflict("RFID evidence changed or conflicts with other records. Review the latest sightings.")
			}
			if err != nil {
				return err
			}
			in.Note = strings.TrimSpace("Operator confirmed after simulated RFID sighting at " + checkpoint + " (" + in.RFIDPassageID + "). " + in.Note)
			if !valid(in.Note, 500) {
				return Invalid("Shorten the movement note to leave room for the sighting reference.")
			}
		}
		destination = "Unknown"
		if *in.Destination != "" {
			err = tx.QueryRow(ctx, "SELECT name FROM location WHERE id::text=$1 FOR SHARE", *in.Destination).Scan(&destination)
			if err != nil {
				return check(err)
			}
		}
		_, err = tx.Exec(ctx, "UPDATE equipment SET location_id=nullif($2,'')::uuid, revision=revision+1 WHERE id::text=$1", in.EquipmentID, *in.Destination)
		if err != nil {
			return check(err)
		}
		_, err = tx.Exec(ctx, `INSERT INTO movement(equipment_id,label,origin,destination,note,recorded_by)
 VALUES($1,$2,$3,$4,$5,$6)`, in.EquipmentID, label, origin, destination, in.Note, actor)
		return err
	})
}
func (s Store) History(ctx context.Context, id string, before int64) ([]Movement, error) {
	r, err := s.DB.Query(ctx, `SELECT recorded_by,consist_name,coalesce(batch_id::text,''),seq,equipment_id,label,origin,destination,source,note,recorded_at FROM movement
 WHERE ($1='' OR equipment_id::text=$1) AND ($2::bigint=0 OR seq<$2) ORDER BY seq DESC LIMIT 50`, id, before)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(r, pgx.RowToStructByPos[Movement])
}
