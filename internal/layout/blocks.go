package layout

import (
	"context"
	"errors"
	"strings"
	"sync"
	"unicode"

	"github.com/jackc/pgx/v5"
)

// Labels are scoped to a drawing. Sections are scoped to their parent block.
func (d Drawing) validateBlocks() error {
	blocks := map[string]string{}
	sections := map[sectionKey]string{}
	for _, s := range d.Segments {
		for _, name := range []string{s.Block, s.Section} {
			if !valid(name, 48) || strings.TrimSpace(name) != name || strings.IndexFunc(name, unicode.IsControl) >= 0 {
				return Invalid("Use block and section names up to 48 characters without leading or trailing spaces.")
			}
		}
		if s.Block == "" && s.Section != "" {
			return Invalid("Assign a block before adding a detection section.")
		}
		lower := strings.ToLower(s.Block)
		if prior, ok := blocks[lower]; ok && prior != s.Block {
			return Invalid("Use consistent capitalization for the same block.")
		}
		blocks[lower] = s.Block
		key := sectionKey{s.Block, strings.ToLower(s.Section)}
		if prior, ok := sections[key]; ok && prior != s.Section {
			return Invalid("Use consistent capitalization for the same detection section.")
		}
		sections[key] = s.Section
	}
	return nil
}

type sectionKey struct{ block, section string }
type DetectorInput struct {
	Revision int64  `json:"revision"`
	Version  int64  `json:"version"`
	Block    string `json:"block"`
	Section  string `json:"section"`
	State    string `json:"state"`
}
type BlockReading struct {
	Name      string            `json:"name"`
	State     string            `json:"state"`
	Uncovered int               `json:"uncovered"`
	Sections  map[string]string `json:"sections"`
}
type Detection struct {
	Revision int64          `json:"revision"`
	Version  int64          `json:"version"`
	Blocks   []BlockReading `json:"blocks"`
}

// Detectors holds simulated indications only. A restart or a new plan
// invalidates every reading, including previously clear sections.
type Detectors struct {
	mu                sync.Mutex
	revision, version int64
	readings          map[sectionKey]string
}

func (s Store) Detect(ctx context.Context, sim *Detectors, input *DetectorInput) (Detection, error) {
	var revision int64
	var d *Drawing
	err := s.DB.QueryRow(ctx, "SELECT plan_revision,physical_plan FROM railroad").Scan(&revision, &d)
	if errors.Is(err, pgx.ErrNoRows) {
		return Detection{}, Missing
	}
	if err != nil {
		return Detection{}, err
	}
	if d == nil {
		d = &Drawing{}
	}
	return sim.evaluate(revision, d.Segments, input)
}

func (sim *Detectors) evaluate(revision int64, segments []Segment, in *DetectorInput) (Detection, error) {
	sim.mu.Lock()
	defer sim.mu.Unlock()
	const stale = Conflict("Plan or detector readings changed. Refresh before trying again.")
	if revision < sim.revision {
		return Detection{}, stale
	}
	if sim.readings == nil || revision != sim.revision {
		sim.revision = revision
		sim.version = 0
		sim.readings = map[sectionKey]string{}
	}
	if in != nil {
		if in.Revision != revision || in.Version != sim.version {
			return Detection{}, stale
		}
		if in.State != "unknown" && in.State != "occupied" && in.State != "clear" {
			return Detection{}, Invalid("Choose unknown, occupied or clear.")
		}
		found := false
		for _, s := range segments {
			if s.Block == in.Block && s.Section == in.Section && s.Section != "" {
				found = true
				break
			}
		}
		if !found {
			return Detection{}, Invalid("Select a saved detection section.")
		}
		sim.readings[sectionKey{in.Block, in.Section}] = in.State
		sim.version++
	}
	result := Detection{Revision: revision, Version: sim.version, Blocks: []BlockReading{}}
	indices := map[string]int{}
	for _, s := range segments {
		if s.Block == "" {
			continue
		}
		i, ok := indices[s.Block]
		if !ok {
			i = len(result.Blocks)
			indices[s.Block] = i
			result.Blocks = append(result.Blocks, BlockReading{Name: s.Block, State: "clear", Sections: map[string]string{}})
		}
		block := &result.Blocks[i]
		state := "unknown"
		if s.Section == "" {
			block.Uncovered++
		} else {
			if v := sim.readings[sectionKey{s.Block, s.Section}]; v != "" {
				state = v
			}
			block.Sections[s.Section] = state
		}
		if state == "occupied" || state == "unknown" && block.State != "occupied" {
			block.State = state
		}
	}
	return result, nil
}
