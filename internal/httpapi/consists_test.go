package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
	"testing"
)

func TestConsist(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	add := func(kind string) string {
		return parse[roster.Equipment](t, check(t, h, "equipment", fmt.Sprintf(`{"kind":%q,"roadNumber":"001"}`, kind), 201)).ID
	}
	engine, car := add("Locomotive"), add("Hopper")
	yard := parse[layout.Location](t, check(t, h, "locations", `{"name":"Main","kind":"Yard","x":1,"y":1}`, 201))
	payload := func(a, b string) string { return fmt.Sprintf(`{"name":"Local","members":[%q,%q],"revision":1}`, a, b) }
	check(t, h, "consists", payload(engine, engine), 400)
	check(t, h, "consists", payload(engine, "missing"), 404)
	c := parse[layout.Consist](t, check(t, h, "consists", payload(car, engine), 201))
	path := "consists/" + c.ID
	check(t, h, "consists", fmt.Sprintf(`{"name":"Other","members":[%q]}`, car), 409)
	checkMethod(t, h, "DELETE", "equipment/"+car, "", 409)
	check(t, h, "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":%q,"revision":0}`, car, yard.ID), 409)
	checkMethod(t, h, "PUT", path, payload(engine, car), 200)
	checkMethod(t, h, "PUT", path, payload(car, engine), 409)
	db.Close()
	db, h = open()
	defer db.Close()
	snapshot := func() layout.Map { return parse[layout.Map](t, check(t, h, "layout", "", 200)) }
	history := func() []layout.Movement { return parse[[]layout.Movement](t, check(t, h, "movements", "", 200)) }
	if got := snapshot().Consists[0]; got.Members[0] != engine || got.Revision != 2 {
		t.Fatal(got)
	}
	move := func(dest string, code int) {
		check(t, h, path+"/movements", fmt.Sprintf(`{"destination":%q,"revision":2,"note":"pickup"}`, dest), code)
	}
	move("", 400)
	move("missing", 404)
	// Reject one member's journal write after the position updates.
	if _, err := db.Exec(t.Context(), "ALTER TABLE movement ADD CONSTRAINT reject_car CHECK (equipment_id <> '"+car+"'::uuid)"); err != nil {
		t.Fatal(err)
	}
	move(yard.ID, 500)
	if len(history()) != 0 {
		t.Fatal("partial history")
	}
	for _, p := range snapshot().Positions {
		if p.LocationID != "" || p.Revision != 0 {
			t.Fatal(p)
		}
	}
	if _, err := db.Exec(t.Context(), "ALTER TABLE movement DROP CONSTRAINT reject_car"); err != nil {
		t.Fatal(err)
	}
	move(yard.ID, 201)
	move(yard.ID, 409)
	for _, p := range snapshot().Positions {
		if p.LocationID != yard.ID || p.Revision != 1 {
			t.Fatal(p)
		}
	}
	checkMethod(t, h, "DELETE", path+"?revision=2", "", 409)
	checkMethod(t, h, "DELETE", path+"?revision=3", "", 200)
	events := history()
	if len(events) != 2 || events[0].BatchID == "" || events[0].BatchID != events[1].BatchID || events[1].ConsistName != "Local" || events[0].Note != "pickup" {
		t.Fatal(events)
	}
	if len(snapshot().Consists) != 0 {
		t.Fatal("still attached")
	}
	check(t, h, "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":"","revision":1}`, car), 201)
	check(t, h, "consists", payload(engine, car), 409)
}
