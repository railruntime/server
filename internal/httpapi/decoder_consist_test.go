// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"testing"

	"github.com/railruntime/server/internal/bench"
)

func TestDecoderGroupProjection(t *testing.T) {
	for _, tt := range []struct {
		target, trim int
		reversed     bool
		want         int
	}{
		{0, 20, true, 0}, {200, 10, true, -220}, {-200, 10, true, 220}, {5, 10, false, 6}, {-5, -20, false, -4},
		{364, 10, true, -400}, {365, 10, true, -402},
	} {
		u := groupUnit{trim: tt.trim, reversed: tt.reversed}
		if got := u.project(tt.target); got != tt.want {
			t.Fatalf("%+v: %d", tt, got)
		}
	}
}

func TestDecoderGroupFeedback(t *testing.T) {
	u := groupUnit{actor: "group", trim: 10, reversed: true}
	o := &bench.Observation{Control: &bench.Control{Actor: "group", Owner: "web", State: "accepted", Demand: -220}, Sample: &bench.Sample{Demand: -220}}
	if !u.owned(o, 200) || u.owned(o, -200) || u.owned(nil, 200) {
		t.Fatal("invalid target check")
	}
	o.Sample.Demand = 0
	if u.owned(o, 200) {
		t.Fatal("ignored decoder sample")
	}
	o.Sample.Demand = -220
	o.Control.Actor = "individual"
	if u.owned(o, 200) {
		t.Fatal("individual grant used for group")
	}
	o.Control.Actor = "group"
	o.Control.State = "uncertain"
	if u.owned(o, 200) {
		t.Fatal("accepted uncertain grant")
	}
}

func TestDecoderGroupLineup(t *testing.T) {
	g := decoderGroup{units: []groupUnit{{id: "lead", device: "a"}, {id: "rear", device: "b", profile: "installed"}}}
	a, b := g.units[0], g.units[1]
	if !g.matches([]groupUnit{a, b}) || g.matches([]groupUnit{b, a}) || g.matches([]groupUnit{a}) {
		t.Fatal("powered order changed")
	}
	b.profile = "new"
	if g.matches([]groupUnit{a, b}) {
		t.Fatal("profile changed")
	}
	b = g.units[1]
	b.reversed = true
	if g.matches([]groupUnit{a, b}) {
		t.Fatal("mount changed")
	}
}
