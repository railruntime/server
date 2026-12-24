// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/throttle"
	"testing"
)

func TestLiveDecoder(t *testing.T) {
	profile := "original"
	speed := 250
	v := decoderView{Instance: "running", OwnerLabel: "Handheld", ProfileID: profile, Control: &bench.Control{Speed: &speed, ProfileID: &profile, Recovery: true}}
	v.Profile = throttle.DefaultProfile()
	v.link = "commands"
	v.storageError = true
	if d := observeDecoder(v); d.Synced || d.Link != "commands" || !d.StorageError {
		t.Fatal(d)
	}
	v.Control.MotionProfile = true
	if !observeDecoder(v).Synced {
		t.Fatal("confirmed motion settings missing")
	}
	if d := observeDecoder(v); !d.Online || !d.Recovery || d.Speed != nil || d.Demand != nil || d.Functions != nil {
		t.Fatal(d)
	}
	bits := uint8(3)
	v.Sample = &bench.Sample{Demand: 0, Functions: &bits, Trip: true}
	if d := observeDecoder(v); !d.Trip || *d.Speed != 250 || *d.Demand != 0 || d.Owner != "Handheld" || len(d.Functions) != 2 || d.Functions[1] != "Bell" {
		t.Fatal(d)
	}
	v.ProfileID = "edited"
	if d := observeDecoder(v); d.Synced || d.Functions[0] != "Slot 1" {
		t.Fatal(d)
	}
	bits = 0
	if d := observeDecoder(v); d.Functions == nil || len(d.Functions) != 0 {
		t.Fatal(d)
	}
}
