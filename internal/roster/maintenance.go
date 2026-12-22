package roster

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
)

type ServiceState struct {
	Out      bool   `json:"outOfService"`
	Days     int    `json:"inspectionDays"`
	Next     string `json:"nextInspection"`
	Revision int64  `json:"serviceRevision"`
}

type ServiceInput struct {
	Kind      string `json:"kind"`
	Performed string `json:"performed"`
	Notes     string `json:"notes"`
	Out       *bool  `json:"outOfService"`
	Days      *int   `json:"inspectionDays"`
	Revision  *int64 `json:"serviceRevision"`
}

type Record struct {
	Revision  int64     `json:"serviceRevision"`
	Label     string    `json:"label"`
	Kind      string    `json:"kind"`
	Performed string    `json:"performed"`
	Notes     string    `json:"notes"`
	Actor     string    `json:"recordedBy"`
	At        time.Time `json:"recordedAt"`
	Out       bool      `json:"outOfService"`
	Days      int       `json:"inspectionDays"`
	Next      string    `json:"nextInspection"`
}

var ErrServiceChanged = errors.New("Service history changed. Review the latest record before saving.")

func (s Store) ServiceHistory(ctx context.Context, id string, before int64) ([]Record, error) {
	rows, err := s.DB.Query(ctx, `SELECT revision,label,kind,to_char(performed,'YYYY-MM-DD'),notes,recorded_by,recorded_at,out_of_service,inspection_days,coalesce(to_char(next_inspection,'YYYY-MM-DD'),'')
 FROM service_record WHERE equipment_id=$1::uuid AND ($2::bigint=0 OR revision<$2) ORDER BY revision DESC LIMIT 50`, id, before)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Record])
}

func (s Store) RecordService(ctx context.Context, id string, in ServiceInput) (ServiceState, error) {
	var state ServiceState
	in.Notes = strings.TrimSpace(in.Notes)
	if in.Out == nil || in.Revision == nil || *in.Revision < 0 || in.Notes != "" && !valid(in.Notes, 2000) {
		return state, Invalid("Include service status, revision and up to 2000 characters of notes.")
	}
	switch in.Kind {
	case "Inspection":
		if in.Days == nil || *in.Days < 0 || *in.Days > 3650 {
			return state, Invalid("Choose an inspection interval of 0–3650 days.")
		}
	case "Service", "Repair", "Status":
		if in.Days != nil {
			return state, Invalid("Only inspections set the next inspection interval.")
		}
	default:
		return state, Invalid("Choose an inspection, repair, service or status change.")
	}
	// Allow the device-local work date in every time zone, including UTC+14.
	day, err := time.Parse("2006-01-02", in.Performed)
	if err != nil || day.Year() < 1 || day.After(time.Now().UTC().Add(14*time.Hour)) {
		return state, Invalid("Enter a valid work date no later than today.")
	}
	err = activity.Write(ctx, s.DB, func(tx pgx.Tx) error {
		// The planner locks simulation before choosing cars. Take locks in the same order.
		if _, err := tx.Exec(ctx, "SELECT economy_id FROM simulation ORDER BY economy_id FOR UPDATE"); err != nil {
			return err
		}
		var label string
		err := tx.QueryRow(ctx, `SELECT concat_ws(' ',kind,nullif(reporting_mark,''),road_number),out_of_service,inspection_days,coalesce(to_char(next_inspection,'YYYY-MM-DD'),''),service_revision FROM equipment WHERE id=$1::uuid FOR UPDATE`, id).Scan(&label, &state.Out, &state.Days, &state.Next, &state.Revision)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if state.Revision != *in.Revision {
			return ErrServiceChanged
		}
		if in.Kind == "Status" && state.Out == *in.Out {
			return Invalid("Select a different service status.")
		}
		if in.Kind == "Inspection" {
			state.Days = *in.Days
			state.Next = ""
			if state.Days != 0 {
				state.Next = day.AddDate(0, 0, state.Days).Format("2006-01-02")
			}
		}
		state.Out = *in.Out
		state.Revision++
		_, err = tx.Exec(ctx, `UPDATE equipment SET out_of_service=$2,inspection_days=$3,next_inspection=nullif($4,'')::date,service_revision=$5 WHERE id=$1::uuid`, id, state.Out, state.Days, state.Next, state.Revision)
		if err != nil {
			return err
		}
		actor := activity.Actor(ctx)
		_, err = tx.Exec(ctx, `INSERT INTO service_record(equipment_id,revision,label,kind,performed,notes,recorded_by,out_of_service,inspection_days,next_inspection)
 VALUES($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,nullif($10,'')::date)`, id, state.Revision, label, in.Kind, day, in.Notes, actor, state.Out, state.Days, state.Next)
		if err != nil {
			return err
		}
		status := "In service"
		if state.Out {
			status = "Out of service"
		}
		_, err = tx.Exec(ctx, "INSERT INTO activity(actor,area,action,subject) VALUES($1,'Maintenance',$2,$3)", actor, in.Kind, label+" · "+status)
		return err
	})
	return state, err
}
