// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"math"
	"slices"
	"testing"
	"time"
)

func TestTrainReaderCrossings(t *testing.T) {
	start := time.Now()
	segment := Segment{Kind: "straight", B: Point{20, 0}, Block: "Main", Section: "A", Checkpoints: map[string]float64{"near": .1, "far": .8}}
	d := Drawing{Segments: []Segment{segment}}
	speed := 0
	var seen []string
	var times []time.Duration
	in := TrainInput{Speed: 20, Length: 4, Cab: &CabBinding{Speed: func(int) int { return speed }}, Observe: func(id string, at time.Time, reverse bool) {
		if reverse {
			id = "-" + id
		}
		seen = append(seen, id)
		times = append(times, at.Sub(start).Round(time.Millisecond))
	}}
	train, err := newTrain(d, Route{Name: "Main", Entries: []int{1}}, in, start)
	if err != nil {
		t.Fatal(err)
	}
	sim := Detectors{trains: map[string]*testTrain{"Main": train}, trainPlan: d, readings: map[sectionKey]string{}}
	sim.TickTrain(start.Add(time.Second))
	speed = 100
	sim.TickTrain(start.Add(2 * time.Second))
	speed = 0
	sim.TickTrain(start.Add(3 * time.Second))
	speed = -100
	sim.TickTrain(start.Add(4 * time.Second))
	speed = 100
	sim.TickTrain(start.Add(6 * time.Second))
	if !slices.Equal(seen, []string{"far", "near", "-near", "-far", "far", "near"}) {
		t.Fatal(seen)
	}
	if times[0] != 1300*time.Millisecond || times[1] != 2*time.Second {
		t.Fatal(times)
	}
	if len(sim.trains) != 0 {
		t.Fatal("train failed to exit")
	}
}

func TestFlexCheckpointDistance(t *testing.T) {
	s := Segment{Kind: "flex", B: Point{20, 0}, Control: &Point{2, 0}}
	if got := lengthTo(s, .5); math.Abs(got-6) > 1e-9 {
		t.Fatal(got)
	}
}
