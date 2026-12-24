// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"testing"
	"time"
)

func peerFixture(t *testing.T) (*Detectors, *virtualHub, time.Time) {
	t.Helper()
	d := Drawing{Segments: []Segment{{Block: "Line", Section: "West"}, {Block: "Line", Section: "East"}, {}}, Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}}}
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

func TestPeerDelayedAcknowledgement(t *testing.T) {
	for _, delay := range []time.Duration{heartbeatTimeout - time.Nanosecond, heartbeatTimeout} {
		t.Run(delay.String(), func(t *testing.T) {
			sim, h, now := peerFixture(t)
			join, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now)
			if err != nil {
				t.Fatal(err)
			}
			sim.throw("SW", "reverse", now)
			frame := PeerInput{join.Sequence, []PeerSample{{1, "normal", 0}, {2, "clear", 0}}}
			command, _, err := sim.exchange(h.ID, join.Secret, frame, now)
			if err != nil || command.Channels[0].Request == 0 {
				t.Fatal("missing throw", err)
			}
			frame.Sequence = command.Sequence
			frame.Samples[0] = PeerSample{1, "reverse", command.Channels[0].Request}
			reply, _, err := sim.exchange(h.ID, join.Secret, frame, now.Add(delay))
			if sim.positions["SW"] != "unknown" {
				t.Fatal("acknowledgement established points")
			}
			if delay == heartbeatTimeout {
				if err != ErrPeer || h.Status != "timeout" || sim.feedback["SW"].Acknowledged {
					t.Fatal("late acknowledgement revived timed-out session")
				}
				return
			}
			if err != nil || !sim.feedback["SW"].Acknowledged || !sim.feedback["SW"].Moving {
				t.Fatal("valid delayed acknowledgement was lost", err)
			}
			frame.Sequence = reply.Sequence
			_, _, err = sim.exchange(h.ID, join.Secret, frame, now.Add(delay+time.Second))
			if err != nil || sim.positions["SW"] != "reverse" {
				t.Fatal("fresh reading failed after delayed acknowledgement", err)
			}
		})
	}
}

func TestPeerLostReplyAndReplacement(t *testing.T) {
	sim, h, now := peerFixture(t)
	join, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now)
	if err != nil {
		t.Fatal(err)
	}
	sim.throw("SW", "reverse", now)
	frame := PeerInput{join.Sequence, []PeerSample{{1, "normal", 0}, {2, "occupied", 0}}}
	// The server processed this report, but the throw reply never reached the peer.
	if _, _, err = sim.exchange(h.ID, join.Secret, frame, now); err != nil {
		t.Fatal(err)
	}
	frame.Samples[1].Value = "clear"
	key := sectionKey{"Line", "West"}
	if _, _, err = sim.exchange(h.ID, join.Secret, frame, now.Add(time.Second)); err == nil || sim.readings[key] != "occupied" {
		t.Fatal("retry of lost exchange changed occupancy")
	}
	now = now.Add(heartbeatTimeout)
	if !sim.TickTrain(now) || h.Status != "timeout" {
		t.Fatal("rejected retry prolonged session")
	}
	if err := sim.manageHub(HubCommand{Action: "pair", ID: h.ID}, now, nil); err != nil {
		t.Fatal(err)
	}
	next, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now)
	if err != nil || next.Channels[0].Request != 0 || sim.feedback["SW"].Requested != "" {
		t.Fatal("pending throw carried into replacement session", err)
	}
	// Both processes have the same sequence number. Only the new bearer works.
	frame.Sequence = next.Sequence
	if _, _, err = sim.exchange(h.ID, join.Secret, frame, now); err != ErrPeer || sim.readings[key] != "unknown" {
		t.Fatal("old process supplied a reading after replacement")
	}
	if _, _, err = sim.exchange(h.ID, next.Secret, frame, now); err != nil || sim.readings[key] != "clear" {
		t.Fatal("new process could not supply fresh readings", err)
	}
}

func TestPeerIndependentHeartbeats(t *testing.T) {
	sim, west, now := peerFixture(t)
	if err := sim.manageHub(HubCommand{Action: "create", Name: "East"}, now, nil); err != nil {
		t.Fatal(err)
	}
	var east *virtualHub
	for id, h := range sim.hubs {
		if id != west.ID {
			east = h
		}
	}
	for _, cmd := range []HubCommand{
		{Action: "bind", ID: east.ID, Channel: 1, Target: HubTarget{Block: "Line", Section: "East"}},
		{Action: "disconnect", ID: east.ID},
		{Action: "pair", ID: east.ID},
	} {
		if err := sim.manageHub(cmd, now, nil); err != nil {
			t.Fatal(err)
		}
	}
	join := func(h *virtualHub) PeerReply {
		t.Helper()
		reply, _, err := sim.exchange(h.ID, h.peer.secret, PeerInput{}, now)
		if err != nil {
			t.Fatal(err)
		}
		return reply
	}
	a, b := join(west), join(east)
	if _, _, err := sim.exchange(west.ID, a.Secret, PeerInput{a.Sequence, []PeerSample{{1, "normal", 0}, {2, "clear", 0}}}, now); err != nil {
		t.Fatal(err)
	}
	frame := PeerInput{b.Sequence, []PeerSample{{1, "occupied", 0}}}
	if _, _, err := sim.exchange(east.ID, a.Secret, frame, now); err != ErrPeer {
		t.Fatal("credential accepted on wrong hub")
	}
	next, _, err := sim.exchange(east.ID, b.Secret, frame, now.Add(heartbeatTimeout/2))
	if err != nil {
		t.Fatal(err)
	}
	sim.TickTrain(now.Add(heartbeatTimeout))
	if west.Status != "timeout" || east.Status != "external" || sim.readings[sectionKey{"Line", "West"}] != "unknown" || sim.readings[sectionKey{"Line", "East"}] != "occupied" {
		t.Fatal("timeout crossed hub boundaries")
	}
	frame.Sequence = next.Sequence
	frame.Samples[0].Value = "clear"
	if _, _, err = sim.exchange(east.ID, b.Secret, frame, now.Add(heartbeatTimeout)); err != nil || sim.readings[sectionKey{"Line", "East"}] != "clear" {
		t.Fatal("surviving hub could not report", err)
	}
}
