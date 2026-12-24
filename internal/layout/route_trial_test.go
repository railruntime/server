// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"encoding/json"
	"os"
	"os/exec"
	"testing"
	"time"
)

// Probe the real start command on a fresh reservation for each observation.
// Starting changes both models, so a successful probe must end the case.
func TestPeerRouteTrial(t *testing.T) {
	for _, tc := range []struct {
		name, points, block    string
		replace, relock, allow bool
	}{
		{"ack", "unknown", "unknown", false, false, false},
		{"stuck", "normal", "clear", false, false, false},
		{"occupied", "reverse", "occupied", false, false, false},
		{"unknown", "reverse", "unknown", false, false, false},
		{"ready", "reverse", "clear", false, false, true},
		{"replacement", "reverse", "clear", true, false, false},
		{"relocked", "reverse", "clear", true, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			j := Point{10, 0}
			line := func(a, b Point) Segment { return Segment{Kind: "straight", A: a, B: b, Block: "Line", Section: "A"} }
			d := Drawing{Segments: []Segment{line(Point{}, j), line(j, Point{20, 0}), line(j, Point{15, 5})},
				Turnouts: []Turnout{{Name: "SW", Common: 1, Through: 2, Branch: 4, Position: "normal"}},
				Routes:   []Route{{Name: "main", Entries: []int{0, 2}}, {Name: "siding", Entries: []int{0, 4}}}}
			d.legacyIDs(1)
			sim := &Detectors{}
			apply := func(m *TurnoutInput) Detection {
				t.Helper()
				if m != nil {
					m.Revision = 1
					m.Version = sim.version
				}
				s, err := sim.evaluate(1, d, nil, m)
				if err != nil {
					t.Fatal(err)
				}
				return s
			}
			s := apply(&TurnoutInput{Hub: &HubCommand{Action: "create", Name: "Tower"}})
			id := s.Hubs[0].ID
			hub := func(action string, ch int, target HubTarget) {
				t.Helper()
				apply(&TurnoutInput{Hub: &HubCommand{Action: action, ID: id, Channel: ch, Target: target}})
			}
			hub("bind", 1, HubTarget{Turnout: "SW"})
			hub("bind", 2, HubTarget{Block: "Line", Section: "A"})
			pair := func() string {
				hub("disconnect", 0, HubTarget{})
				hub("pair", 0, HubTarget{})
				reply, _, err := sim.Exchange(id, sim.hubs[id].peer.secret, PeerInput{})
				if err != nil {
					t.Fatal(err)
				}
				return reply.Secret
			}
			secret := pair()
			send := func(seq, ack uint64, points, block string) PeerReply {
				t.Helper()
				reply, _, err := sim.Exchange(id, secret, PeerInput{seq, []PeerSample{{1, points, ack}, {2, block, 0}}})
				if err != nil {
					t.Fatal(err)
				}
				return reply
			}
			send(1, 0, "normal", "clear")
			apply(&TurnoutInput{Name: "siding", Route: true})
			cmd := send(2, 0, "normal", "clear").Channels[0]
			if cmd.Request == 0 || cmd.Position != "reverse" {
				t.Fatal(cmd)
			}
			send(3, cmd.Request, "unknown", "unknown")
			actions := []string{"bind", "points normal", "block clear", "request siding", "ack"}
			if tc.replace {
				old := secret
				secret = pair()
				if _, _, err := sim.Exchange(id, old, PeerInput{4, []PeerSample{{1, "reverse", cmd.Request}, {2, "clear", 0}}}); err != ErrPeer {
					t.Fatal("old session", err)
				}
				send(1, 0, tc.points, tc.block)
				actions = append(actions, "disconnect", "bind", "report 1 2 block 2 clear")
			} else if tc.name != "ack" {
				send(4, cmd.Request, tc.points, tc.block)
			}
			actions = append(actions, "points "+tc.points, "block "+tc.block)
			if tc.relock {
				apply(&TurnoutInput{Name: "siding", Route: true, Release: true})
				apply(&TurnoutInput{Name: "siding", Route: true})
				actions = append(actions, "release", "request siding", "ack", "points reverse", "block clear")
				if req := send(2, 0, "reverse", "clear").Channels[0].Request; req != 0 {
					send(3, req, "unknown", "unknown")
					send(4, req, "reverse", "clear")
				}
			}
			s = apply(nil)
			guard := s.Interlocking["siding"]
			if !guard.Locked || s.Positions["SW"] != tc.points || s.Blocks[0].State != tc.block {
				t.Fatalf("unexpected evidence %+v %v %v", guard, s.Positions, s.Blocks)
			}
			_, err := sim.evaluate(1, d, nil, &TurnoutInput{Revision: 1, Version: sim.version, Name: "main", Route: true})
			if err == nil || s.Interlocking["main"].Reason != "Conflicts with locked route siding." {
				t.Fatal("competing route", err, s.Interlocking)
			}
			err = sim.commandTrain(d, TrainInput{Action: "start", Route: "siding", Speed: 10, Length: 2}, guard, time.Now())
			t.Logf("dispatcher: requested reverse, acknowledged, points %s, block %s, siding locked, main excluded, start=%t reason=%q", tc.points, tc.block, err == nil, guard.Reason)
			if (err == nil) != tc.allow || (guard.Reason == "") != tc.allow {
				t.Fatal(err, guard)
			}
			if dir := os.Getenv("RAILRUNTIME_HUB"); dir != "" {
				run := exec.Command("python3", append([]string{"-B", "testdata/route_trial.py", dir}, actions...)...)
				out, e := run.CombinedOutput()
				if e != nil {
					t.Fatalf("%v %s", e, out)
				}
				var row struct {
					Points, Block, State string
					Allowed              bool
				}
				if json.Unmarshal(out, &row) != nil || row.Points != tc.points || row.Block != tc.block || row.State == "" || row.Allowed != tc.allow {
					t.Fatalf("hub disagrees after %v: %s", actions, out)
				}
				t.Logf("hub: %s", out)
			}
		})
	}
}
