package layout

import (
	"context"
	"errors"
	"maps"
	"strings"
	"sync"
	"time"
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
	Simulation *SensorSimulation `json:"simulation,omitempty"`
	Revision   int64             `json:"revision"`
	Version    int64             `json:"version"`
	Block      string            `json:"block"`
	Section    string            `json:"section"`
	State      string            `json:"state"`
}
type BlockReading struct {
	Sensors   map[string]SensorReport `json:"sensors,omitempty"`
	Name      string                  `json:"name"`
	State     string                  `json:"state"`
	Uncovered int                     `json:"uncovered"`
	Sections  map[string]string       `json:"sections"`
}
type TurnoutInput struct {
	Hub        *HubCommand        `json:"-"`
	Simulation *TurnoutSimulation `json:"simulation,omitempty"`
	Train      *TrainInput        `json:"-"`
	Release    bool               `json:"-"`
	Route      bool               `json:"-"`
	Revision   int64              `json:"revision"`
	Version    int64              `json:"version"`
	Name       string             `json:"name"`
	Position   string             `json:"position"`
}
type Detection struct {
	Signals        map[string]SignalReading     `json:"signals"`
	PairingCode    string                       `json:"pairingCode,omitempty"`
	Hubs           []HubView                    `json:"hubs"`
	Feedback       map[string]TurnoutFeedback   `json:"feedback"`
	Trains         []TrainState                 `json:"trains"`
	Interlocking   map[string]RouteStatus       `json:"interlocking"`
	LockedTurnouts map[string]string            `json:"lockedTurnouts"`
	Routes         map[string]map[string]string `json:"routes"`
	Positions      map[string]string            `json:"positions"`
	Revision       int64                        `json:"revision"`
	Version        int64                        `json:"version"`
	Blocks         []BlockReading               `json:"blocks"`
}

// Detectors holds simulated indications only. A restart or a new plan
// invalidates every reading, including previously clear sections.
type Detectors struct {
	wiringVersion int64
	hubs          map[string]*virtualHub
	bindings      map[HubTarget]*hubChannel
	interrupted   map[string]string
	sensors       map[sectionKey]*sensor

	sampleOrder       uint64
	notifySensors     bool
	trains            map[string]*testTrain
	trainPlan         Drawing
	progress          map[string]ReleaseProgress
	mu                sync.Mutex
	revision, version int64
	readings          map[sectionKey]string
	feedback          map[string]TurnoutFeedback
	pendingThrows     map[string]time.Time
	routeSettings     map[string]map[string]string
	positions         map[string]string
	locked            map[string]bool
}

func (s Store) Detect(ctx context.Context, sim *Detectors, input *DetectorInput, move *TurnoutInput) (Detection, error) {
	var revision int64
	var d *Drawing
	var storage hubStorage
	err := s.DB.QueryRow(ctx, "SELECT plan_revision,physical_plan,hub_config,hub_revision FROM track_layout WHERE id=$1 AND EXISTS(SELECT FROM railroad)", s.LayoutID).Scan(&revision, &d, &storage.config, &storage.version)
	if errors.Is(err, pgx.ErrNoRows) {
		return Detection{}, Missing
	}
	if err != nil {
		return Detection{}, err
	}
	if d == nil {
		d = &Drawing{}
	}
	d.legacyIDs(revision)
	storage.write = func(w wiring) error { return s.saveWiring(ctx, revision, storage.version, w) }
	return sim.evaluateStored(revision, *d, input, move, &storage)
}

func (sim *Detectors) evaluate(revision int64, drawing Drawing, in *DetectorInput, move *TurnoutInput) (Detection, error) {
	return sim.evaluateStored(revision, drawing, in, move, nil)
}

func (sim *Detectors) evaluateStored(revision int64, drawing Drawing, in *DetectorInput, move *TurnoutInput, storage *hubStorage) (Detection, error) {
	segments := drawing.Segments
	routes := map[string]map[string]string{}
	if len(drawing.Routes) > 0 {
		graph, err := drawing.topology()
		if err != nil {
			return Detection{}, err
		}
		routes, err = drawing.routeSettings(graph)
		if err != nil {
			return Detection{}, err
		}
	}
	sim.mu.Lock()
	defer sim.mu.Unlock()
	const stale = Conflict("Plan or simulated state changed. Refresh before trying again.")
	if revision < sim.revision {
		return Detection{}, stale
	}
	if sim.readings == nil || revision != sim.revision {
		sim.revision = revision
		sim.version = 0
		sim.readings = map[sectionKey]string{}
		sim.sensors = map[sectionKey]*sensor{}
		sim.hubs = map[string]*virtualHub{}
		sim.bindings = map[HubTarget]*hubChannel{}
		sim.interrupted = map[string]string{}
		sim.trainPlan = drawing
		sim.notifySensors = false
		sim.positions = map[string]string{}
		sim.feedback = map[string]TurnoutFeedback{}
		sim.pendingThrows = map[string]time.Time{}
		sim.routeSettings = routes
		sim.locked = map[string]bool{}
		sim.progress = map[string]ReleaseProgress{}
		sim.trains = map[string]*testTrain{}
		for _, t := range drawing.Turnouts {
			sim.positions[t.Name] = t.Position
			sim.feedback[t.Name] = TurnoutFeedback{TurnoutSimulation: TurnoutSimulation{Fault: "none"}, last: t.Position}
		}
		if storage != nil {
			sim.wiringVersion = storage.version
			sim.restore(storage.config)
		}
	} else if storage != nil && storage.version != sim.wiringVersion {
		return Detection{}, stale
	}
	now := time.Now()
	// A request can arrive between timer ticks. Never authorize against
	// expired evidence, and still notify other browsers on the next tick.
	if sim.updateHubs(now) {
		sim.notifySensors = true
	}
	if sim.updateSensors(now) {
		sim.notifySensors = true
	}
	if move != nil {
		if move.Revision != revision || move.Version != sim.version {
			return Detection{}, stale
		}
		if in != nil {
			return Detection{}, Invalid("Choose a single simulation action.")
		}
		guards, switches := sim.interlocking(drawing, routes, sim.blockReadings(segments))
		if move.Hub != nil {
			if err := sim.manageHub(*move.Hub, now, storage); err != nil {
				return Detection{}, err
			}
		} else if move.Train != nil {
			if err := sim.commandTrain(drawing, *move.Train, guards[move.Train.Route], now); err != nil {
				return Detection{}, err
			}
		} else if move.Route {
			settings, ok := routes[move.Name]
			if !ok {
				return Detection{}, Invalid("Choose a saved route.")
			}
			status := guards[move.Name]
			if status.Locked != move.Release {
				return Detection{}, Conflict("The route lock changed. Refresh before trying again.")
			}
			if status.Reason != "" && !status.CanRelease {
				return Detection{}, Conflict(status.Reason)
			}
			if move.Release {
				if !status.CanRelease {
					return Detection{}, Conflict("Remove the train before releasing the route.")
				}
				delete(sim.locked, move.Name)
				delete(sim.interrupted, move.Name)
				delete(sim.progress, move.Name)
			} else {
				for name, target := range settings {
					sim.throw(name, target, now)
				}
				sim.locked[move.Name] = true
				for _, r := range drawing.Routes {
					if r.Name == move.Name && r.ReleaseMode != "" {
						keys, _ := r.sequence(segments)
						sim.progress[r.Name] = ReleaseProgress{Total: len(keys)}
						break
					}
				}
			}
		} else {
			if _, ok := sim.positions[move.Name]; !ok {
				return Detection{}, Invalid("Choose a saved turnout.")
			}
			if sim.unavailable(HubTarget{Turnout: move.Name}) {
				return Detection{}, Conflict("Turnout hub offline.")
			}
			if move.Simulation != nil {
				if sim.external(HubTarget{Turnout: move.Name}) {
					return Detection{}, Conflict("The external peer owns point feedback.")
				}
				if move.Position != "" {
					return Detection{}, Invalid("Configure feedback separately from throwing the turnout.")
				}
				if err := sim.configure(move.Name, switches[move.Name], *move.Simulation); err != nil {
					return Detection{}, err
				}
			} else {
				if move.Position != "normal" && move.Position != "reverse" {
					return Detection{}, Invalid("Choose a saved turnout and a normal or reverse position.")
				}
				if owner := switches[move.Name]; owner != "" {
					return Detection{}, Conflict("Turnout locked by " + owner + ".")
				}
				if sim.positions[move.Name] == "unknown" {
					return Detection{}, Conflict("Wait for turnout feedback.")
				}
				sim.throw(move.Name, move.Position, now)
			}
		}
		sim.version++
	}
	if in != nil {
		if in.Revision != revision || in.Version != sim.version {
			return Detection{}, stale
		}
		if in.Simulation == nil && in.State != "unknown" && in.State != "occupied" && in.State != "clear" {
			return Detection{}, Invalid("Choose unknown, occupied or clear.")
		}
		for _, t := range sim.trains {
			if in.Simulation == nil && t.blocks[in.Block] {
				return Detection{}, Conflict("The train on " + t.Route + " controls readings on this block.")
			}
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
		key := sectionKey{in.Block, in.Section}
		if sim.external(HubTarget{Block: in.Block, Section: in.Section}) {
			return Detection{}, Conflict("The external peer owns this detector.")
		}
		if sim.unavailable(HubTarget{Block: in.Block, Section: in.Section}) {
			return Detection{}, Conflict("Section hub offline.")
		}
		if in.Simulation != nil {
			if in.State != "" {
				return Detection{}, Invalid("Set sensor options separately from a reading.")
			}
			if err := sim.configureSensor(drawing, key, *in.Simulation); err != nil {
				return Detection{}, err
			}
		} else {
			sim.observeSection(drawing, key, in.State, now)
		}
		sim.version++
	}
	result := Detection{Hubs: sim.hubViews(now), Feedback: maps.Clone(sim.feedback), Routes: routes, Positions: maps.Clone(sim.positions), Revision: revision, Version: sim.version, Blocks: sim.blockReadings(segments)}
	if move != nil && move.Hub != nil && move.Hub.Action == "pair" {
		result.PairingCode = sim.hubs[move.Hub.ID].peer.secret
	}
	result.Trains = make([]TrainState, 0, len(sim.trains))
	for _, r := range drawing.Routes {
		if t := sim.trains[r.Name]; t != nil {
			result.Trains = append(result.Trains, t.TrainState)
		}
	}
	result.Interlocking, result.LockedTurnouts = sim.interlocking(drawing, routes, result.Blocks)
	result.Signals = result.signalReadings(drawing.Signals)
	return result, nil
}
func (sim *Detectors) blockReadings(segments []Segment) []BlockReading {
	return sim.trainBlocks(segments, nil)
}

func (sim *Detectors) trainBlocks(segments []Segment, footprint map[sectionKey]bool) []BlockReading {
	blocks := []BlockReading{}
	indices := map[string]int{}
	for _, s := range segments {
		if s.Block == "" {
			continue
		}
		i, ok := indices[s.Block]
		if !ok {
			i = len(blocks)
			indices[s.Block] = i
			blocks = append(blocks, BlockReading{Name: s.Block, State: "clear", Sections: map[string]string{}})
		}
		block := &blocks[i]
		state := "unknown"
		if s.Section == "" {
			block.Uncovered++
		} else {
			if v := sim.readings[sectionKey{s.Block, s.Section}]; v != "" {
				state = v
			}
			if sensor := sim.sensors[sectionKey{s.Block, s.Section}]; sensor != nil {
				if block.Sensors == nil {
					block.Sensors = map[string]SensorReport{}
				}
				block.Sensors[s.Section] = sensor.SensorReport
				if sensor.Status == "pending" {
					state = "unknown"
				}
			}
			key := sectionKey{s.Block, s.Section}
			if state == "occupied" && footprint[key] && !sim.external(HubTarget{Block: s.Block, Section: s.Section}) {
				if sensor := sim.sensors[key]; sensor == nil || sensor.Status == "reported" {
					state = "clear"
				}
			}
			block.Sections[s.Section] = state
		}
		if state == "occupied" || state == "unknown" && block.State != "occupied" {
			block.State = state
		}
	}
	return blocks
}
