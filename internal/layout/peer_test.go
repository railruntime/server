// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"testing"
	"time"
)

func peerFixture(t *testing.T) (*Detectors, *virtualHub, time.Time) {
	t.Helper()
	d := Drawing{Segments: []Segment{{Block: "Line", Section: "West"}, {}, {}}, Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}}}
	d.legacyIDs(1)
	sim := &Detectors{}
	if _, err := sim.evaluate(1, d, nil, nil); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	apply := func(cmd HubCommand) {
		t.Helper()
		if err := sim.manageHub(cmd, now, nil); err != nil {
			t.Fatal(err)
		}
	}
	apply(HubCommand{Action: "create", Name: "Test"})
	id := sim.hubViews(now)[0].ID
	apply(HubCommand{Action: "bind", ID: id, Channel: 1, Target: HubTarget{Turnout: "SW"}})
	apply(HubCommand{Action: "bind", ID: id, Channel: 2, Target: HubTarget{Block: "Line", Section: "West"}})
	apply(HubCommand{Action: "disconnect", ID: id})
	apply(HubCommand{Action: "pair", ID: id})
	return sim, sim.hubs[id], now
}

func TestPeerExchange(t *testing.T) {
	sim, h, now := peerFixture(t)
	code := h.peer.secret
	r, _, err := sim.exchange(h.ID, code, PeerInput{}, now)
	if err != nil || r.Secret == code || r.Secret == "" || r.Sequence != 1 || len(r.Channels) != 2 {
		t.Fatal("enrollment failed")
	}
	if _, _, err := sim.exchange(h.ID, code, PeerInput{}, now); err != ErrPeer {
		t.Fatal("code reused")
	}
	key := sectionKey{"Line", "West"}
	send := func(seq, ack uint64, points, block string, reject bool) PeerReply {
		t.Helper()
		in := PeerInput{Sequence: seq, Samples: []PeerSample{{1, points, ack}, {2, block, 0}}}
		response, _, err := sim.exchange(h.ID, r.Secret, in, now)
		if reject != (err != nil) {
			t.Fatal(seq, err)
		}
		return response
	}
	send(1, 0, "normal", "occupied", false)
	send(1, 0, "reverse", "clear", true)
	send(2, 0, "reverse", "bad", true)
	sim.observeSection(sim.trainPlan, key, "clear", now)
	if sim.positions["SW"] != "normal" || sim.readings[key] != "occupied" {
		t.Fatal("untrusted update")
	}
	sim.throw("SW", "reverse", now)
	reply := send(2, 0, "reverse", "clear", false)
	if reply.Channels[0].Request != 1 || sim.positions["SW"] != "unknown" {
		t.Fatal("old report confirmed points")
	}
	send(3, 0, "reverse", "clear", true)
	send(3, 1, "reverse", "clear", false)
	if !sim.feedback["SW"].Moving || sim.positions["SW"] != "unknown" {
		t.Fatal("ack confirmed points")
	}
	reply = send(4, 1, "normal", "clear", false)
	if reply.Channels[0].Request != 0 || sim.positions["SW"] != "normal" || sim.feedback["SW"].Moving {
		t.Fatal("stuck turnout not reported")
	}
	if !sim.TickTrain(now.Add(heartbeatTimeout)) || h.Status != "timeout" || sim.positions["SW"] != "unknown" || sim.readings[key] != "unknown" {
		t.Fatal("lost session retained evidence")
	}
	if _, _, err := sim.exchange(h.ID, r.Secret, PeerInput{}, now); err != ErrPeer {
		t.Fatal("session reused")
	}
}

func TestPeerDeadlines(t *testing.T) {
	sim, h, now := peerFixture(t)
	if _, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now.Add(2*time.Minute)); err != ErrPeer {
		t.Fatal("expired code accepted")
	}
	sim, h, now = peerFixture(t)
	r, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now)
	if err != nil {
		t.Fatal(err)
	}
	sim.throw("SW", "reverse", now)
	for i := 1; i <= 5; i++ {
		ack := uint64(1)
		if i == 1 {
			ack = 0
		}
		_, _, err = sim.exchange(h.ID, r.Secret, PeerInput{uint64(i), []PeerSample{{1, "unknown", ack}, {2, "unknown", 0}}}, now.Add(time.Duration(i)*2*time.Second))
		if (i == 5) != (err == ErrPeer) {
			t.Fatal(i, err)
		}
	}
	if h.Status != "timeout" || sim.feedback["SW"].Moving {
		t.Fatal("throw did not expire")
	}
}

func TestPeerSnapshotDoesNotInventCrossingOrder(t *testing.T) {
	d := Drawing{Segments: []Segment{{Block: "North", Section: "A"}, {Block: "North", Section: "B"}}, Routes: []Route{{Name: "Main", Entries: []int{0, 2}, ReleaseMode: "sequence"}}}
	sim := Detectors{trainPlan: d, locked: map[string]bool{"Main": true}, progress: map[string]ReleaseProgress{"Main": {Total: 2, Entered: 2, Cleared: 1}},
		readings: map[sectionKey]string{{"North", "A"}: "clear", {"North", "B"}: "occupied"}}
	h := &virtualHub{channels: map[int]*hubChannel{}}
	for n, section := range []string{"B", "A"} {
		h.channels[n+1] = &hubChannel{ChannelView: ChannelView{Target: HubTarget{Block: "North", Section: section}}}
	}
	sim.guardSnapshot(h, []PeerSample{{1, "clear", 0}, {2, "occupied", 0}})
	if sim.progress["Main"].Fault == "" {
		t.Fatal("inferred clearance before re-entry")
	}
}
