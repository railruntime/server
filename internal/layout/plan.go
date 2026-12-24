package layout

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/picture"
)

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type Segment struct {
	ID          string             `json:"id,omitempty"`
	SectionID   string             `json:"sectionId,omitempty"`
	Checkpoints map[string]float64 `json:"checkpoints,omitempty"`
	Block       string             `json:"block,omitempty"`
	Section     string             `json:"section,omitempty"`
	Kind        string             `json:"kind"`
	A           Point              `json:"a"`
	B           Point              `json:"b"`
	Control     *Point             `json:"control,omitempty"`
}
type Drawing struct {
	Routes   []Route          `json:"routes,omitempty"`
	Signals  []Signal         `json:"signals,omitempty"`
	Turnouts []Turnout        `json:"turnouts,omitempty"`
	Width    float64          `json:"width"`
	Height   float64          `json:"height"`
	Grid     float64          `json:"grid"`
	Segments []Segment        `json:"segments"`
	Pins     map[string]Point `json:"pins"`
	Opacity  int              `json:"opacity"`
	Scale    int              `json:"scale"`
	Offset   Point            `json:"offset"`
}
type Plan struct {
	Revision int64   `json:"revision"`
	Drawing  Drawing `json:"drawing"`
	Image    []byte  `json:"image"`
}

func (d Drawing) validate() error {
	if err := d.validateGeometry(); err != nil {
		return err
	}
	graph, err := d.topology()
	if err == nil {
		var settings map[string]map[string]string
		settings, err = d.routeSettings(graph)
		if err == nil {
			err = d.validateSignalRoutes(settings)
		}
	}
	return err
}
func (d Drawing) validateGeometry() error {
	if d.Width < 1 || d.Width > 5000 || d.Height < 1 || d.Height > 5000 || d.Grid < 0.25 || d.Grid > 5000 || d.Opacity < 0 || d.Opacity > 100 || d.Scale < 1 || d.Scale > 1000 || d.Offset.X < -5000 || d.Offset.X > 5000 || d.Offset.Y < -5000 || d.Offset.Y > 5000 {
		return Invalid("Check plan dimensions, grid and background settings.")
	}
	if d.Segments == nil || d.Pins == nil || len(d.Segments) > 5000 || len(d.Pins) > 10000 {
		return Invalid("Expected up to 5,000 segments and 10,000 pins.")
	}
	inside := func(p Point) bool { return p.X >= 0 && p.X <= d.Width && p.Y >= 0 && p.Y <= d.Height }
	if err := d.validateSignals(); err != nil {
		return err
	}
	if err := d.validateBlocks(); err != nil {
		return err
	}
	seen := make(map[string]bool)
	for _, s := range d.Segments {
		for id, at := range s.Checkpoints {
			if id == "" || seen[id] || at < 0 || at > 1 || len(seen) >= 10000 {
				return Invalid("Place each RFID checkpoint once at a position between 0 and 1.")
			}
			seen[id] = true
		}
		if !inside(s.A) || !inside(s.B) || s.A == s.B {
			return Invalid("Use distinct endpoints inside the plan.")
		}
		switch s.Kind {
		case "straight":
			if s.Control != nil {
				return Invalid("Straight track has no curve handle.")
			}
		case "arc", "flex":
			if s.Control == nil || !inside(*s.Control) {
				return Invalid("Place the curve handle inside the plan.")
			}
		default:
			return Invalid("Unknown track geometry.")
		}
	}
	for _, p := range d.Pins {
		if !inside(p) {
			return Invalid("Place location pins inside the plan.")
		}
	}
	return nil
}

func (s Store) ReadPlan(ctx context.Context) (Plan, error) {
	var p Plan
	var drawing *Drawing
	err := s.DB.QueryRow(ctx, "SELECT plan_revision,physical_plan,plan_background FROM track_layout WHERE id=$1 AND EXISTS(SELECT FROM railroad)", s.LayoutID).Scan(&p.Revision, &drawing, &p.Image)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, Missing
	}
	if drawing != nil {
		p.Drawing = *drawing
		p.Drawing.legacyIDs(p.Revision)
	} else {
		p.Drawing = Drawing{Width: 96, Height: 48, Grid: 1, Scale: 100, Opacity: 50, Segments: []Segment{}, Pins: map[string]Point{}}
	}
	return p, err
}

func (s Store) SavePlan(ctx context.Context, p *Plan, sim *Detectors) (int64, error) {
	if err := p.Drawing.validate(); err != nil {
		return 0, err
	}
	if len(p.Image) > 0 {
		if err := picture.Validate(p.Image); err != nil {
			return 0, Invalid(err.Error())
		}
	}
	ids := make([]string, 0, len(p.Drawing.Pins))
	for id := range p.Drawing.Pins {
		ids = append(ids, id)
	}
	checkpoints := []string{}
	for _, segment := range p.Drawing.Segments {
		for id := range segment.Checkpoints {
			checkpoints = append(checkpoints, id)
		}
	}
	sim.mu.Lock()
	defer sim.mu.Unlock()
	if len(sim.locked) > 0 {
		return 0, Conflict("Release locked routes in Dispatcher before saving the plan.")
	}
	var previous *Drawing
	var config wiring
	var hubVersion int64
	err := s.DB.QueryRow(ctx, "SELECT physical_plan,hub_config,hub_revision FROM track_layout WHERE id=$1 AND plan_revision=$2", s.LayoutID, p.Revision).Scan(&previous, &config, &hubVersion)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, Conflict("Plan changed. Reload before saving.")
	}
	if err != nil {
		return 0, err
	}
	if previous == nil {
		previous = &Drawing{}
	}
	previous.legacyIDs(p.Revision)
	if err := p.Drawing.assignIDs(*previous); err != nil {
		return 0, err
	}
	config.reconcile(p.Drawing)
	var revision int64
	err = activity.Row(ctx, s.DB, `UPDATE track_layout SET hub_config=$7,physical_plan=$1,plan_background=$2,plan_revision=plan_revision+1
 WHERE id=$5 AND EXISTS(SELECT FROM railroad) AND plan_revision=$3 AND hub_revision=$8
 AND (SELECT count(*) FROM location WHERE layout_id=$5 AND id::text=ANY($4::text[]))=cardinality($4::text[])
 AND (SELECT count(*) FROM rfid_checkpoint c JOIN location l ON l.id=c.location_id
      WHERE l.layout_id=$5 AND c.id=ANY($6::text[]))=cardinality($6::text[])
 RETURNING plan_revision`, p.Drawing, p.Image, p.Revision, ids, s.LayoutID, checkpoints, config, hubVersion).Scan(&revision)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, Conflict("Plan, pinned locations or RFID checkpoints changed. Reload the plan and review before saving.")
	}
	if err == nil {
		// Reject pending commands that read the old plan before this save.
		sim.revision = revision
		sim.readings = nil
	}
	return revision, err
}
