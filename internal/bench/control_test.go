// SPDX-License-Identifier: AGPL-3.0-only
package bench

import "testing"

func TestOperatorAuthority(t *testing.T) {
	c := Control{Owner: "none", Offered: "web", Revision: 5}
	o := Observation{Instance: "current", Ready: true, Control: &c}
	d := 450
	r := Request{Instance: "current", Revision: 5, Demand: &d}
	check := func(actor, action, want string) {
		t.Helper()
		r.Action = action
		got, err := authorize(&o, actor, r)
		if got != want || (want == "") != (err != nil) {
			t.Fatalf("%s %s: got %q %v", actor, action, got, err)
		}
	}
	check("tab", "drive", "")
	check("tab", "claim", "claim")
	c.Offered = "handheld"
	check("tab", "claim", "")
	c = Control{Owner: "web", Actor: "tab", State: "accepted", Demand: 100, Revision: 5}
	check("other", "drive", "")
	check("other", "keep", "")
	check("other", "stop", "stop")
	check("tab", "drive", "drive 450")
	check("tab", "handoff", "")
	d = -450
	check("tab", "drive", "")
	c.Demand = 0
	check("tab", "handoff", "handoff")
	c.HandheldRevoked = true
	check("tab", "handoff", "")
	check("other", "stop", "stop")
	c.HandheldRevoked = false
	check("tab", "drive", "drive -450")
	d = 1001
	check("tab", "drive", "")
	c.State = "uncertain"
	check("tab", "keep", "")
	check("tab", "stop", "stop")
	c.State = "accepted"
	c.Revision++
	check("tab", "keep", "")
	check("tab", "stop", "stop")
	o.Instance = "new"
	check("tab", "stop", "")
	o.Control = nil
	check("tab", "drive", "")
}

func TestFunctionAuthority(t *testing.T) {
	c := Control{Owner: "web", Actor: "tab", State: "accepted", Revision: 2, Demand: -400}
	o := Observation{Instance: "current", Ready: true, Control: &c}
	slot, on, mask := 7, true, uint8(0)
	r := Request{Instance: "current", Revision: 2, Action: "function", Slot: &slot, On: &on}
	check := func(actor, want string) {
		t.Helper()
		cmd, err := authorize(&o, actor, r)
		if cmd != want || (want == "") != (err != nil) {
			t.Fatalf("got %q %v", cmd, err)
		}
	}
	check("tab", "")
	o.Sample = &Sample{}
	check("tab", "")
	o.Sample.Functions = &mask
	check("other", "")
	check("tab", "fn 7 1")
	on = false
	check("tab", "fn 7 0")
	slot = 8
	check("tab", "")
	slot = 0
	r.On = nil
	check("tab", "")
	r.On = &on
	c.State = "uncertain"
	check("tab", "")
}

func TestReservedTransfer(t *testing.T) {
	speed := 10
	c := Control{PeerControl: true, Owner: "web", Actor: "one", Revision: 5, State: "accepted", Speed: &speed}
	o := Observation{Instance: "current", Ready: true, Control: &c}
	check := func(actor, action string, ok bool) {
		t.Helper()
		got, err := authorize(&o, actor, Request{Instance: o.Instance, Revision: 5, Action: action})
		if (err == nil) != ok || (ok && got != action) {
			t.Fatalf("%s %s got %q %v", actor, action, got, err)
		}
	}
	check("one", "request", false)
	check("two", "request", true)
	c.Requester = "two"
	check("three", "request", false)
	check("two", "approve", false)
	check("one", "approve", false)
	check("two", "cancel", true)
	check("one", "decline", true)
	check("three", "cancel", false)
	check("one", "handoff", false)
	speed = 0
	check("one", "approve", true)
	c.Owner, c.Actor, c.Requester, c.Reserved, c.Offered = "none", "none", "", "two", "web"
	check("one", "claim", false)
	check("three", "claim", false)
	check("two", "claim", true)
	check("one", "stop", true)
}
