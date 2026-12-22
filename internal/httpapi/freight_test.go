package httpapi

import (
	"encoding/json"
	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/operations"
	"github.com/railruntime/server/internal/roster"
	"slices"
	"testing"
)

func TestFreight(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	encode := func(v any) string {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	car := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"0204"}`, 201))
	engine := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"2026"}`, 201))
	c := parse[layout.Commodity](t, check(t, h, "commodities", `{"name":"Coal","unit":"tons"}`, 201))
	board := func() economy.Board { return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
	state := func() economy.State { return parse[economy.State](t, check(t, h, "economy", "", 200)) }
	dispatch := func(action string, id int64, status int) {
		check(t, h, "freight", encode(economy.Dispatch{Action: action, ID: id}), status)
	}
	advance := func(minutes int) {
		check(t, h, "economy/clock", encode(economy.Change{Revision: state().Clock.Revision, Action: "advance", Minutes: minutes}), 200)
	}
	setup := func(name, dir string, x int, qty float64) string {
		loc := parse[layout.Location](t, check(t, h, "locations", encode(layout.Location{Name: name, Kind: "Industry", X: x, Y: 1}), 201))
		i := layout.Industry{Name: name, LocationID: loc.ID, Produces: []string{}, Consumes: []string{}}
		if dir == "produces" {
			i.Produces = []string{c.ID}
		} else {
			i.Consumes = []string{c.ID}
		}
		saved := parse[layout.Industry](t, check(t, h, "industries", encode(i), 201))
		checkMethod(t, h, "PUT", "economy/inventory", encode(economy.Setting{IndustryID: saved.ID, CommodityID: c.ID, Direction: dir, Revision: state().Clock.Revision, Enabled: true, Capacity: 200, Quantity: &qty, Threshold: 25, Target: 110}), 200)
		return loc.ID
	}
	a := setup("Mine", "produces", 1, 100)
	b := setup("Plant", "consumes", 2, 20)
	move := func(location string, rev int64, code int) {
		check(t, h, "movements", encode(layout.Move{EquipmentID: car.ID, Destination: &location, Revision: &rev}), code)
	}
	capacity := economy.Capacity{CarID: engine.ID, CommodityID: c.ID, Capacity: 70, Load: 15, Unload: 10}
	checkMethod(t, h, "PUT", "freight/capacity", encode(capacity), 400)
	dispatch("generate", 0, 200)
	if len(board().Orders) != 0 {
		t.Fatal("assigned incompatible car")
	}
	capacity.CarID = car.ID
	checkMethod(t, h, "PUT", "freight/capacity", encode(capacity), 200)
	advance(1)
	if len(board().Orders) != 0 {
		t.Fatal("auto enabled by default")
	}
	path := "equipment/" + car.ID + "/maintenance"
	check(t, h, path, `{"kind":"Status","performed":"2024-01-01","outOfService":true,"serviceRevision":0}`, 201)
	dispatch("enable", 0, 200)
	advance(1)
	dispatch("generate", 0, 200)
	if len(board().Orders) != 0 {
		t.Fatal("out-of-service car assigned")
	}
	check(t, h, path, `{"kind":"Status","performed":"2024-01-02","outOfService":false,"serviceRevision":1}`, 201)
	advance(1)
	dispatch("disable", 0, 200)
	dispatch("generate", 0, 200)
	jobs := board().Orders
	if len(jobs) != 1 || jobs[0].Cargo != "70 tons Coal" {
		t.Fatal(jobs)
	}
	// Another 70-ton car should receive only the remaining 20 tons of demand.
	other := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"0205"}`, 201))
	capacity.CarID = other.ID
	checkMethod(t, h, "PUT", "freight/capacity", encode(capacity), 200)
	dispatch("generate", 0, 200)
	dispatch("generate", 0, 200)
	split := board().Orders
	if len(split) != 2 || split[1].Cargo != "20 tons Coal" || split[1].CarID != other.ID {
		t.Fatal(split)
	}
	claim := func(name string, d economy.Dispatch) error {
		_, err := (economy.Store{DB: db}).Dispatch(activity.WithActor(t.Context(), name), d)
		return err
	}
	first := economy.Dispatch{Action: "claim", ID: jobs[0].ID, SessionID: 1}
	check(t, h, "freight", encode(first), 409)
	check(t, h, "operating-sessions", `{"action":"start","name":"Pickup"}`, 200)
	results := make(chan error, 2)
	for _, name := range []string{"sam", "casey"} {
		go func() { results <- claim(name, first) }()
	}
	a1, a2 := <-results, <-results
	if a1 == nil {
		a1, a2 = a2, a1
	}
	if a1 != economy.ClaimConflict || a2 != nil {
		t.Fatal(a1, a2)
	}
	activeBoard := board()
	owned := activeBoard.Orders[0]
	crew := activeBoard.Crew
	// PostgreSQL collation determines where @system appears.
	if len(crew) != 2 || !slices.Contains(crew, "@system") || !slices.Contains(crew, owned.Owner) {
		t.Fatal(activeBoard.Crew, owned)
	}
	if (owned.Owner != "sam" && owned.Owner != "casey") || owned.ClaimID == 0 {
		t.Fatal(owned)
	}
	dispatch("cancel", owned.ID, 409)
	release := economy.Dispatch{Action: "release", ID: owned.ID, ClaimID: owned.ClaimID}
	if claim("other", release) != economy.ClaimConflict || claim("other", economy.Dispatch{Action: "cancel", ID: owned.ID, ClaimID: owned.ClaimID}) != economy.ClaimConflict {
		t.Fatal("another operator could change the job")
	}
	if err := claim("admin", release); err != nil {
		t.Fatal(err)
	}
	if err := claim("sam", first); err != nil {
		t.Fatal(err)
	}
	if claim("admin", release) != economy.ClaimConflict {
		t.Fatal("stale release")
	}
	check(t, h, "freight", encode(economy.Dispatch{Action: "claim", ID: split[1].ID, SessionID: 1}), 200)
	check(t, h, "freight", encode(economy.Dispatch{Action: "cancel", ID: split[1].ID, ClaimID: board().Orders[1].ClaimID}), 200)
	check(t, h, "operating-sessions", `{"action":"end","id":1}`, 200)
	pickup := parse[operations.Report](t, check(t, h, "operating-sessions/1", "", 200))
	if len(pickup.Jobs) != 3 || pickup.Jobs[0].Outcome != "released" || pickup.Jobs[1].Outcome != "unfinished" || pickup.Jobs[2].Outcome != "cancelled" || board().Orders[0].Owner != "" {
		t.Fatal(pickup)
	}
	if len(board().Orders) != 1 || state().Stocks[0].Quantity != 100 {
		t.Fatal("cancellation changed stock")
	}
	id := jobs[0].ID
	checkMethod(t, h, "DELETE", "equipment/"+car.ID, "", 409)
	dispatch("load", id, 400)
	move(a, 0, 201)
	dispatch("load", id, 200)
	move(b, 1, 409)
	train := parse[layout.Consist](t, check(t, h, "consists", encode(layout.Consist{Name: "Local", Members: []string{car.ID}}), 201))
	check(t, h, "consists/"+train.ID+"/movements", encode(layout.TrainMove{Destination: &b, Revision: train.Revision}), 409)
	checkMethod(t, h, "DELETE", "consists/"+train.ID+"?revision=1", "", 200)
	dispatch("depart", id, 400)
	advance(15)
	dispatch("depart", id, 200)
	dispatch("depart", id, 400)
	dispatch("cancel", id, 400)
	dispatch("unload", id, 400)
	db.Close()
	db, h = open()
	defer db.Close()
	if state().Stocks[0].Quantity != 30 || board().Orders[0].Stage != "loaded" {
		t.Fatal(state())
	}
	check(t, h, "operating-sessions", `{"action":"start","name":"Dropoff"}`, 200)
	check(t, h, "freight", encode(first), 409)
	first.SessionID = 2
	check(t, h, "freight", encode(first), 200)
	current := board().Orders[0]
	handle := func(action string, code int) {
		check(t, h, "freight", encode(economy.Dispatch{Action: action, ID: id, ClaimID: current.ClaimID}), code)
	}
	move(b, 1, 201)
	handle("unload", 200)
	handle("deliver", 400)
	advance(10)
	if state().Stocks[1].Quantity != 20 {
		t.Fatal("credited before confirmation")
	}
	handle("deliver", 200)
	check(t, h, "operating-sessions", `{"action":"end","id":2}`, 200)
	report := parse[operations.Report](t, check(t, h, "operating-sessions/2", "", 200))
	if len(report.Jobs) != 1 || report.Jobs[0].Outcome != "delivered" {
		t.Fatal(report)
	}
	if report.Minutes != 10 || report.Moves != 1 || report.Deliveries != 1 || len(report.Receipts) != 1 || report.Receipts[0].Destination != "Plant" {
		t.Fatal(report)
	}
	dispatch("deliver", id, 400)
	if len(board().Receipts) != 1 || len(board().Orders) != 0 || state().Stocks[1].Quantity != 90 {
		t.Fatal(board(), state())
	}
}
