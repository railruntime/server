package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/operations"
	"github.com/railruntime/server/internal/roster"
	"testing"
)

func TestOperatingSessions(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "railroad", `{"name":"River Line"}`, 201)
	const path = "operating-sessions"
	start := `{"action":"start","name":"Freight 101"}`
	check(t, h, path, `{"action":"start","name":" "}`, 400)
	check(t, h, path, start, 200)
	check(t, h, path, start, 409)
	a := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"41"}`, 201))
	b := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"42"}`, 201))
	yard := parse[layout.Location](t, check(t, h, "locations", `{"name":"East","kind":"Yard","x":1,"y":1}`, 201))
	check(t, h, path, fmt.Sprintf(`{"action":"add","id":1,"equipmentId":%q}`, a.ID), 200)
	c := parse[layout.Consist](t, check(t, h, "consists", fmt.Sprintf(`{"name":"Local","members":[%q,%q]}`, a.ID, b.ID), 201))
	check(t, h, "consists/"+c.ID+"/movements", fmt.Sprintf(`{"revision":1,"destination":%q}`, yard.ID), 201)
	live := parse[operations.Report](t, check(t, h, path+"/1", "", 200))
	if live.Ended != nil || len(live.Crew) != 1 || len(live.Equipment) != 2 || live.Moves != 1 || len(live.Movements) != 1 || live.Movements[0].Destination != "East" {
		t.Fatal(live)
	}
	db.Close()
	db, h = open()
	defer db.Close()
	check(t, h, path, `{"action":"end","id":1}`, 200)
	check(t, h, path, start, 200)
	check(t, h, path, `{"action":"end","id":1}`, 409)
	check(t, h, "consists/"+c.ID+"/movements", `{"revision":2,"destination":""}`, 201)
	past := parse[[]operations.Session](t, check(t, h, path+"?before=2", "", 200))
	if len(past) != 1 || past[0].Ended == nil || past[0].Moves != 1 {
		t.Fatal(past)
	}
	check(t, h, path+"/999", "", 404)
}

func TestConcurrentStart(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	store := operations.Store{DB: db}
	done := make(chan error, 2)
	for _, name := range []string{"Alex", "Casey"} {
		go func() {
			_, err := store.Change(t.Context(), operations.Command{Action: "start", Name: name})
			done <- err
		}()
	}
	first, second := <-done, <-done
	if first == nil {
		first, second = second, first
	}
	if first != operations.Conflict || second != nil {
		t.Fatalf("expected a single winning session, got %v and %v", first, second)
	}
}
