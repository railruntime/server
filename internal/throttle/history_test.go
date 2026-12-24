// SPDX-License-Identifier: AGPL-3.0-only
package throttle

import (
	"strings"
	"testing"
	"time"
)

func TestConsistHistory(t *testing.T) {
	var events []string
	sim := Simulator{Record: func(ids []string, actor, message string) {
		events = append(events, strings.Join(ids, ",")+" "+actor+" "+message)
	}}
	driver := Controller{User: "alex", Tab: "private", Expiry: time.Now().Add(time.Hour)}
	other := Controller{User: "pat", Tab: "another", Expiry: driver.Expiry}
	settings := Settings{Members: []Member{{Unit: Unit{ID: "a"}}, {Unit: Unit{ID: "b"}}}}
	const group = "consist:train"
	run := func(user Controller, action string) {
		t.Helper()
		state, _, err := sim.Apply(group, user, nil, true, settings)
		if err != nil {
			t.Fatal(err)
		}
		if _, _, err = sim.Apply(group, user, &Command{Action: action, Revision: state.Revision}, true, settings); err != nil {
			t.Fatal(action, err)
		}
	}
	run(driver, "take")
	run(driver, "heartbeat")
	run(driver, "light")
	run(other, "request")
	run(driver, "approve")
	if _, _, err := sim.Apply("b", driver, &Command{Action: "emergency"}, false, Settings{}); err != nil {
		t.Fatal(err)
	}
	sim.cabs[group].deadline = time.Time{}
	sim.Tick()
	want := []string{"a,b alex Consist · Control taken", "a alex Consist · Headlight on", "a,b pat Consist · Control requested", "a,b alex Consist · Control transferred to pat", "a,b alex Consist · Emergency stop applied", "a,b pat Consist · Control expired"}
	if strings.Join(events, "|") != strings.Join(want, "|") {
		t.Fatal(events)
	}
}
