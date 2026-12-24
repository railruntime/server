package layout

import (
	"math"
	"slices"
	"sort"
	"time"
)

// Cab bindings are supplied by the authenticated throttle handler only.
type CabBinding struct {
	Units []string
	ID    string
	Ready func() bool
	Speed func(boundary int) int
}

// Distance, speed and length use drawing inches and wall-clock seconds.
type TrainInput struct {
	ApproachSpeed float64        `json:"approachSpeed,omitempty"`
	RFIDConsist   string         `json:"rfidConsist,omitempty"`
	RFIDRevision  int64          `json:"rfidRevision,omitempty"`
	Observe       ReaderObserver `json:"-"`
	Cab           *CabBinding    `json:"-"`
	Revision      int64          `json:"revision"`
	Version       int64          `json:"version"`
	Route         string         `json:"route"`
	Action        string         `json:"action"`
	Speed         float64        `json:"speed"`
	Length        float64        `json:"length"`
}
type TrainState struct {
	ApproachSpeed float64 `json:"approachSpeed,omitempty"`
	Restriction   string  `json:"restriction,omitempty"`
	Cab           string  `json:"cab,omitempty"`
	Reverse       bool    `json:"reverse,omitempty"`

	Route    string  `json:"route"`
	Speed    float64 `json:"speed"`
	Length   float64 `json:"length"`
	Distance float64 `json:"distance"`
	Total    float64 `json:"total"`
	Paused   bool    `json:"paused"`
}
type crossing struct {
	at    float64
	key   sectionKey
	state string
}

// ReaderObserver runs inside the simulation lock. Implementations must only
// enqueue observations without blocking or changing control state.
type ReaderObserver func(checkpoint string, at time.Time, reverse bool)

type readerCrossing struct {
	at         float64
	checkpoint string
}

type testTrain struct {
	entries    []blockEntry
	footprint  map[sectionKey]bool
	readers    []readerCrossing
	nextReader int
	observe    ReaderObserver
	TrainState

	events         []crossing
	cursor         int
	cab            *CabBinding
	maximum        float64
	blocks         map[string]bool
	last, reported time.Time
}

// Match the editor's circular arc and 64-step quadratic length calculations.
func trackLength(s Segment) float64 { return lengthTo(s, 1) }

// A flex marker uses a Bézier parameter, not a fraction of arc length.
func lengthTo(s Segment, fraction float64) float64 {
	dist := func(a, b Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }
	a, b := s.A, s.B
	chord := dist(a, b)
	if s.Control == nil {
		return chord * fraction
	}
	c := *s.Control
	if s.Kind == "arc" {
		cross := math.Abs((c.X-a.X)*(b.Y-a.Y) - (c.Y-a.Y)*(b.X-a.X))
		if cross <= 1e-7 {
			return chord * fraction
		}
		radius := dist(a, c) * dist(b, c) * chord / (2 * cross)
		angle := 2 * math.Asin(math.Min(1, chord/(2*radius)))
		if (a.X-c.X)*(b.X-c.X)+(a.Y-c.Y)*(b.Y-c.Y) > 0 {
			angle = 2*math.Pi - angle
		}
		return radius * angle * fraction
	}
	length, last := 0.0, a
	for i := 1; i <= 64; i++ {
		t := math.Min(fraction, float64(i)/64)
		u := 1 - t
		next := Point{u*u*a.X + 2*u*t*c.X + t*t*b.X, u*u*a.Y + 2*u*t*c.Y + t*t*b.Y}
		length += dist(last, next)
		last = next
		if t == fraction {
			break
		}
	}
	return length
}

func newTrain(d Drawing, r Route, in TrainInput, now time.Time) (*testTrain, error) {
	if in.Speed < 0.5 || in.Speed > 48 || in.Length < 1 || in.Length > 240 {
		return nil, Invalid("Use 0.5–48 inches per second and a length of 1–240 inches.")
	}
	t := &testTrain{observe: in.Observe, TrainState: TrainState{Route: r.Name, Speed: in.Speed, Length: in.Length}, blocks: map[string]bool{}, last: now, reported: now}
	if in.ApproachSpeed != 0 {
		if in.Cab != nil || in.ApproachSpeed < 0.5 || in.ApproachSpeed > in.Speed {
			return nil, Invalid("Use an approach speed of 0.5 in/s up to the test train speed.")
		}
		t.ApproachSpeed = in.ApproachSpeed
		t.maximum = in.Speed
		t.footprint = map[sectionKey]bool{}
	}
	if in.Cab != nil {
		t.cab = in.Cab
		t.Cab = in.Cab.ID
		t.maximum = in.Speed
		t.Speed = 0
		t.Paused = true
	}
	seen := map[sectionKey]bool{}
	var prev sectionKey
	for i, port := range r.Entries {
		s := d.Segments[port/2]
		key := sectionKey{s.Block, s.Section}
		if s.Section == "" || s.Block == "" || key != prev && seen[key] {
			return nil, Invalid("The train needs continuous detection with no return to a previous section.")
		}
		if t.ApproachSpeed > 0 && key.block != prev.block {
			t.entries = append(t.entries, blockEntry{t.Total, key.block})
		}
		if key != prev {
			if i > 0 {
				t.events = append(t.events, crossing{t.Total + t.Length, prev, "clear"})
			}
			t.events = append(t.events, crossing{t.Total, key, "occupied"})
			seen[key] = true
			t.blocks[s.Block] = true
			prev = key
		}
		length := trackLength(s)
		// Model a single read window as the midpoint passes the reader.
		for id, fraction := range s.Checkpoints {
			offset := lengthTo(s, fraction)
			if port%2 != 0 {
				offset = length - offset
			}
			t.readers = append(t.readers, readerCrossing{t.Total + offset + t.Length/2, id})
		}
		t.Total += length
	}
	t.events = append(t.events, crossing{t.Total + t.Length, prev, "clear"})
	sort.Slice(t.readers, func(i, j int) bool {
		a, b := t.readers[i], t.readers[j]
		return a.at < b.at || a.at == b.at && a.checkpoint < b.checkpoint
	})
	// A single tick may span several boundaries. Enter before clearing on ties.
	sort.SliceStable(t.events, func(i, j int) bool {
		a, b := t.events[i], t.events[j]
		return a.at < b.at || a.at == b.at && a.state == "occupied" && b.state == "clear"
	})
	return t, nil
}

func (sim *Detectors) commandTrain(d Drawing, in TrainInput, guard RouteStatus, now time.Time) error {
	t := sim.trains[in.Route]
	if in.Action == "start" {
		if t != nil {
			return Conflict("A train is already on this route.")
		}
		if in.Cab != nil {
			for _, other := range sim.trains {
				if other.cab == nil {
					continue
				}
				if other.Cab == in.Cab.ID {
					return Conflict("This cab is already on " + other.Route + ".")
				}
				for _, id := range in.Cab.Units {
					if slices.Contains(other.cab.Units, id) {
						return Conflict("A locomotive is already on " + other.Route + ".")
					}
				}
			}
		}
		if !guard.Locked || guard.Reason != "" {
			return Conflict("Lock a clear route first.")
		}
		if p := guard.Progress; p != nil && (p.Entered != 0 || p.Fault != "") {
			return Conflict("Release and lock the route again before starting a test.")
		}
		for _, r := range d.Routes {
			if r.Name != in.Route {
				continue
			}
			next, err := newTrain(d, r, in, now)
			if err != nil {
				return err
			}
			if in.Cab != nil && !in.Cab.Ready() {
				return Conflict("Take control and stop in Forward before placing this cab.")
			}
			if next.ApproachSpeed > 0 {
				sim.protectedStep(next, 0)
				if next.Speed == 0 {
					return Conflict(next.Restriction)
				}
			}
			sim.trains[in.Route] = next
			sim.crossings(next, now)
			return nil
		}
		return Invalid("Choose a saved route.")
	}
	if t == nil {
		return Conflict("The train is no longer on this route.")
	}
	if t.cab != nil {
		if in.Action != "remove" {
			return Conflict("Use the cab to control this train.")
		}
		if t.cab.Speed(0) != 0 || !t.Paused {
			return Conflict("Stop the cab before removing the train.")
		}
	}
	switch in.Action {
	case "pause":
		t.Paused = true
	case "resume":
		t.Paused = false
		t.last = now
	case "remove":
		// Removing a train is not evidence of clearance. Keep the lock.
		for k, v := range sim.readings {
			s := sim.sensors[k]
			if t.blocks[k.block] && (v == "occupied" || s != nil && s.Status == "pending") {
				sim.observeSection(d, k, "unknown", now)
			}
		}
		delete(sim.trains, t.Route)
	default:
		return Invalid("Choose start, pause, resume or remove.")
	}
	return nil
}

func (sim *Detectors) setReading(d Drawing, key sectionKey, state string) {
	if sim.readings[key] == state {
		return
	}
	sim.readings[key] = state
	if len(sim.progress) > 0 {
		sim.advance(d, key, state, sim.blockReadings(d.Segments))
	}
}
func (sim *Detectors) crossings(t *testTrain, now time.Time) bool {
	changed := false
	for t.cursor > 0 && t.events[t.cursor-1].at > t.Distance {
		t.cursor--
		e := t.events[t.cursor]
		inverse := "occupied"
		if e.state == "occupied" {
			inverse = "clear"
		}
		sim.observeSection(sim.trainPlan, e.key, inverse, now)
		changed = true
	}
	for t.cursor < len(t.events) && t.events[t.cursor].at <= t.Distance {
		e := t.events[t.cursor]
		t.cursor++
		if t.footprint != nil {
			if e.state == "occupied" {
				t.footprint[e.key] = true
			} else {
				delete(t.footprint, e.key)
			}
		}
		sim.observeSection(sim.trainPlan, e.key, e.state, now)
		changed = true
	}
	if t.cursor == len(t.events) {
		delete(sim.trains, t.Route)
	}
	return changed
}

// TickTrain runs independently of open browser tabs and never queries PostgreSQL.
func (sim *Detectors) TickTrain(now time.Time) bool {
	sim.mu.Lock()
	defer sim.mu.Unlock()
	if sim.readings == nil {
		return false
	}
	notify := sim.updateHubs(now) || sim.notifySensors
	notify = sim.updateSensors(now) || notify
	sim.notifySensors = false
	notify = sim.finishDueThrows(now) || notify
	for _, t := range sim.trains {
		if sim.tickOne(t, now) {
			notify = true
		}
	}
	return notify
}
func (sim *Detectors) tickOne(t *testTrain, now time.Time) bool {
	if !now.After(t.last) {
		return false
	}
	elapsed := now.Sub(t.last).Seconds()
	t.last = now
	motionChanged := false
	if t.cab != nil {
		percent := t.cab.Speed(0)
		speed := math.Abs(float64(percent)) * t.maximum / 100
		motionChanged = t.Paused != (percent == 0)
		t.Speed = speed
		t.Paused = percent == 0
		if percent != 0 {
			motionChanged = motionChanged || t.Reverse != (percent < 0)
			t.Reverse = percent < 0
		}
	}
	if t.Paused {
		return motionChanged
	}
	from := t.Distance
	step := elapsed * t.Speed
	if t.ApproachSpeed > 0 {
		oldSpeed, oldReason := t.Speed, t.Restriction
		step = sim.protectedStep(t, elapsed)
		motionChanged = oldSpeed != t.Speed || oldReason != t.Restriction
		if step == 0 {
			return motionChanged
		}
	}
	if t.Reverse {
		if p, ok := sim.progress[t.Route]; ok && t.Distance > 0 && p.Fault == "" {
			p.Fault = "Train reversed."
			sim.progress[t.Route] = p
		}
		t.Distance = math.Max(0, t.Distance-step)
		if t.Distance == 0 {
			t.cab.Speed(-1)
			t.Speed = 0
			t.Paused = true
			motionChanged = true
		}
	} else {
		t.Distance += step
		if len(t.entries) > 1 && t.Distance >= t.entries[1].at {
			t.entries = t.entries[1:]
		}
	}
	t.observeReaders(from, step, now, elapsed)
	changed := sim.crossings(t, now)
	if sim.trains[t.Route] == nil && t.cab != nil {
		t.cab.Speed(1)
	}
	if changed {
		sim.version++
	}
	reportInterval := time.Second
	if t.ApproachSpeed > 0 {
		reportInterval = 250 * time.Millisecond
	}
	if changed || motionChanged || now.Sub(t.reported) >= reportInterval {
		t.reported = now
		return true
	}
	return false
}

func (sim *Detectors) UsesCab(id string, units []string) bool {
	sim.mu.Lock()
	defer sim.mu.Unlock()
	for _, t := range sim.trains {
		if t.cab == nil {
			continue
		}
		if t.cab.ID == id {
			return true
		}
		for _, unit := range units {
			if slices.Contains(t.cab.Units, unit) {
				return true
			}
		}
	}
	return false
}

// The cursor partitions markers at or behind the midpoint from those ahead.
// Keep this separate from detection and route release, including on reversal.
func (t *testTrain) observeReaders(from, step float64, now time.Time, elapsed float64) {
	if t.observe == nil || from == t.Distance {
		return
	}
	emit := func(r readerCrossing) {
		remaining := max(0, 1-math.Abs(r.at-from)/step)
		t.observe(r.checkpoint, now.Add(-time.Duration(remaining*elapsed*float64(time.Second))), t.Reverse)
	}
	for t.nextReader > 0 && t.readers[t.nextReader-1].at > t.Distance {
		t.nextReader--
		emit(t.readers[t.nextReader])
	}
	for t.nextReader < len(t.readers) && t.readers[t.nextReader].at <= t.Distance {
		emit(t.readers[t.nextReader])
		t.nextReader++
	}
}
