package layout

import "testing"

func TestSignalRules(t *testing.T) {
	d := Drawing{Width: 10, Height: 10, Segments: []Segment{{Block: "A"}, {Block: "B"}}, Turnouts: []Turnout{{Name: "East"}}}
	s := Signal{Name: "Home", At: Point{2, 4}, Block: "A", Next: "B", Turnout: "East", Position: "normal"}
	d.Signals = []Signal{s, {Name: "Starter", Block: "B"}}
	if err := d.validateSignals(); err != nil {
		t.Fatal(err)
	}
	for _, edit := range []func(*Signal){
		func(s *Signal) { s.Name = "starter" }, func(s *Signal) { s.At.X = 11 }, func(s *Signal) { s.Block = "C" }, func(s *Signal) { s.Next = "A" }, func(s *Signal) { s.Next = "C" }, func(s *Signal) { s.Turnout = "West" }, func(s *Signal) { s.Position = "" }, func(s *Signal) { s.Turnout = "" }} {
		bad := s
		edit(&bad)
		d.Signals[0] = bad
		if d.validateSignals() == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
}

func TestSignalLinksAndRoutes(t *testing.T) {
	d := Drawing{Width: 10, Height: 10, Segments: []Segment{{Block: "A"}, {Block: "B"}}, Turnouts: []Turnout{{Name: "East"}}, Routes: []Route{{Name: "Main", Entries: []int{0}}}}
	settings := map[string]map[string]string{"Main": {"East": "normal"}}
	home := Signal{Name: "Home", Block: "A", Next: "B", NextSignal: "Starter", Route: "Main", Turnout: "East", Position: "normal"}
	d.Signals = []Signal{home, {Name: "Starter", Block: "B"}}
	if d.validateSignals() != nil || d.validateSignalRoutes(settings) != nil {
		t.Fatal("valid links rejected")
	}
	for _, edit := range []func(*Signal){
		func(s *Signal) { s.NextSignal = "Home" },
		func(s *Signal) { s.NextSignal = "Missing" },
		func(s *Signal) { s.Next = "" },
		func(s *Signal) { s.Route = "Missing" },
		func(s *Signal) { s.Block = "B"; s.Next = ""; s.NextSignal = "" },
		func(s *Signal) { s.Position = "reverse" },
	} {
		d.Signals[0] = home
		edit(&d.Signals[0])
		if d.validateSignals() == nil && d.validateSignalRoutes(settings) == nil {
			t.Errorf("accepted %+v", d.Signals[0])
		}
	}
}

func TestAutomaticBlockSignals(t *testing.T) {
	a := Signal{Name: "A", Block: "North", Next: "South", NextSignal: "B"}
	b := Signal{Name: "B", Block: "South", Next: "North", NextSignal: "A", Turnout: "Junction", Position: "normal", Route: "Main"}
	d := Detection{Positions: map[string]string{"Junction": "normal"}, Feedback: map[string]TurnoutFeedback{}, Blocks: []BlockReading{{Name: "North", State: "clear"}, {Name: "South", State: "clear"}}, Interlocking: map[string]RouteStatus{}}
	check := func(first, second string) {
		t.Helper()
		for _, signals := range [][]Signal{{a, b}, {b, a}} {
			r := d.signalReadings(signals)
			if r["A"].Aspect != first || r["B"].Aspect != second || r["A"].Reason == "" || r["B"].Reason == "" {
				t.Fatalf("expected %s/%s, got %+v", first, second, r)
			}
		}
	}
	check("Approach", "Stop")
	d.Interlocking["Main"] = RouteStatus{Locked: true}
	check("Clear", "Clear")
	for _, state := range []string{"unknown", "occupied"} {
		d.Blocks[0].State = state
		check("Stop", "Approach")
		d.Blocks[1].State = state
		check("Stop", "Stop")
		d.Blocks[0].State = "clear"
		check("Approach", "Stop")
		d.Blocks[1].State = "clear"
	}
	for _, pos := range []string{"reverse", "unknown", ""} {
		d.Positions["Junction"] = pos
		check("Approach", "Stop")
	}
	d.Positions["Junction"] = "normal"
	d.Feedback["Junction"] = TurnoutFeedback{Moving: true, Acknowledged: true}
	check("Approach", "Stop")
	delete(d.Feedback, "Junction")
	d.Interlocking["Main"] = RouteStatus{Locked: true, Reason: "Hub lost contact."}
	check("Approach", "Stop")
	d.Interlocking["Main"] = RouteStatus{Locked: true, Progress: &ReleaseProgress{Fault: "Interrupted."}}
	check("Approach", "Stop")
	a.NextSignal = ""
	check("Clear", "Stop")
	a.Next = ""
	d.Blocks[1].State = "occupied"
	check("Clear", "Stop")
}

func TestSignalOnHubLoss(t *testing.T) {
	sim, h, now := peerFixture(t)
	drawing := sim.trainPlan
	drawing.Signals = []Signal{{Name: "Home", Block: "Line", Turnout: "SW", Position: "normal"}}
	sim.readings[sectionKey{"Line", "East"}] = "clear"
	join, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now)
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = sim.exchange(h.ID, join.Secret, PeerInput{join.Sequence, []PeerSample{{1, "normal", 0}, {2, "clear", 0}}}, now)
	if err != nil {
		t.Fatal(err)
	}
	check := func(want string) {
		t.Helper()
		state, err := sim.evaluate(1, drawing, nil, nil)
		if err != nil || state.Signals["Home"].Aspect != want {
			t.Fatalf("want %s, got %+v, %v", want, state.Signals, err)
		}
	}
	check("Clear")
	sim.TickTrain(now.Add(heartbeatTimeout))
	check("Stop")
}
