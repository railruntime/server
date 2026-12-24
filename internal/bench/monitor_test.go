// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func observation(boot, seq uint64, age int) *Observation {
	return &Observation{Instance: strings.Repeat("a", 32), Ready: true, Sample: &Sample{Boot: boot, Seq: seq, Demand: 250}, Age: &age}
}
func TestFreshness(t *testing.T) {
	m := new(Monitor)
	now := time.Now()
	m.update(observation(1, 3, 1500), now)
	m.update(observation(1, 3, 0), now.Add(100*time.Millisecond))
	if m.Status(now.Add(499*time.Millisecond)).Reading.Sample == nil || m.Status(now.Add(500*time.Millisecond)).Reading.Sample != nil {
		t.Fatal("duplicate renewed the sample or expired early")
	}
	m.update(nil, now)
	if m.Status(now).Online {
		t.Fatal("still online")
	}
	m.update(observation(1, 3, 0), now)
	if m.Status(now).Reading.Sample != nil {
		t.Fatal("replay after disconnect")
	}
	m.update(observation(2, 1, 0), now)
	if m.Status(now).Reading.Sample == nil {
		t.Fatal("new boot rejected")
	}
	for _, o := range []*Observation{observation(1, 4, 0), observation(2, 2, 2000), observation(2, 0, 0)} {
		m.update(o, now)
		if m.Status(now).Reading.Sample != nil {
			t.Fatal("stale observation")
		}
	}
	if m.Status(now.Add(2 * time.Second)).Online {
		t.Fatal("stalled poller")
	}
}
func TestSignedPoll(t *testing.T) {
	m, err := New(strings.Repeat("a", 64), "")
	if err != nil {
		t.Fatal(err)
	}
	var first string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data := []byte(`{"instance":"12345678901234567890123456789012","ready":true}`)
		if first == "" {
			mac := hmac.New(sha256.New, m.key)
			mac.Write([]byte(r.Header.Get("X-Rail-Challenge")))
			mac.Write(data)
			first = hex.EncodeToString(mac.Sum(nil))
		}
		w.Header().Set("X-Rail-Proof", first)
		w.Write(data)
	}))
	defer srv.Close()
	m.url = srv.URL
	if m.poll(t.Context()) == nil || m.poll(t.Context()) != nil {
		t.Fatal("challenge verification")
	}
}

func TestFleetConfig(t *testing.T) {
	key := strings.Repeat("ab", 32)
	second := strings.Repeat("cd", 32)
	list := `[{"name":"Yard","port":8765,"key":"` + key + `"},{"name":"Main","port":8766,"key":"` + second + `"}]`
	fleet, err := Configure(list, "", "")
	if err != nil || len(fleet) != 2 || fleet.IDs()[0] == fleet.IDs()[1] {
		t.Fatal("expected two independent monitors", err)
	}
	single, err := Configure("", key, "")
	if err != nil || single.IDs()[0] != fleet.IDs()[0] {
		t.Fatal("lost single device identity")
	}
	for _, bad := range []string{"bad", strings.Replace(list, "Main", "yard", 1), strings.Replace(list, "8766", "8765", 1), strings.Replace(list, second, key, 1), strings.Replace(list, second, "", 1)} {
		if _, err := Configure(bad, "", ""); err == nil {
			t.Error("accepted invalid fleet")
		}
	}
	if _, err := Configure(list, key, ""); err == nil {
		t.Fatal("mixed configuration")
	}
}

func TestInterruptedWebSupervision(t *testing.T) {
	m := &Monitor{}
	now := time.Now()
	report := func(owner string, at time.Time) *Observation {
		o := observation(1, 1, 0)
		o.Control = &Control{Owner: owner, Actor: "alice", State: "accepted", Revision: 4}
		m.update(o, at)
		return o
	}
	report("none", now)
	if report("web", now).Control.Recovery {
		t.Fatal("fresh claim blocked")
	}
	m.update(nil, now)
	for i := 1; i <= 2; i++ {
		o := report("web", now.Add(time.Duration(i)*time.Second))
		req := Request{Instance: o.Instance, Action: "keep", Revision: 4}
		if _, err := authorize(o, "alice", req); err == nil {
			t.Fatal("restored a stale lease")
		}
		req.Action = "stop"
		if _, err := authorize(o, "other", req); err != nil {
			t.Fatal(err)
		}
	}
	if report("handheld", now.Add(5*time.Second)).Control.Recovery {
		t.Fatal("handheld requires web supervision")
	}
	if !report("web", now.Add(8*time.Second)).Control.Recovery {
		t.Fatal("silent gap missed")
	}
	report("none", now.Add(9*time.Second))
	if report("web", now.Add(10*time.Second)).Control.Recovery {
		t.Fatal("fresh claim blocked")
	}
}
