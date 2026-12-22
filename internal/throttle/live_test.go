package throttle

import (
	"testing"
	"time"
)

func TestLiveDoesNotRenew(t *testing.T) {
	var sim Simulator
	if len(sim.Live()) != 0 {
		t.Fatal("unexpected initial readings")
	}
	driver := Controller{User: "alex", Tab: "private", Expiry: time.Now().Add(time.Hour)}
	state, _, err := sim.Apply("77", driver, &Command{Action: "take"}, true, Settings{})
	if err != nil {
		t.Fatal(err)
	}
	deadline := sim.cabs["77"].deadline
	if sim.Live()["77"].Owner != "alex" || deadline != sim.cabs["77"].deadline {
		t.Fatal("observation changed lease")
	}
	_, _, err = sim.Apply("77", driver, &Command{Action: "disconnect", Revision: state.Revision}, true, Settings{})
	if err != nil {
		t.Fatal(err)
	}
	if row, ok := sim.Live()["77"]; !ok || row.Connected || row.Owner != "" {
		t.Fatal(row)
	}
}
