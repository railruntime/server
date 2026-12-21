package httpapi

import (
	"encoding/json"
	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
	"testing"
)

func TestEconomy(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	ctx := t.Context()
	read := func() economy.State { return parse[economy.State](t, check(t, h, "economy", "", 200)) }
	encode := func(v any) string {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	clock := func(action string, minutes, code int) {
		check(t, h, "economy/clock", encode(economy.Change{Action: action, Revision: read().Clock.Revision, Minutes: minutes, Multiplier: 60}), code)
	}
	if s := read(); s.Clock.Running || s.Clock.Offline || len(s.Stocks) > 0 {
		t.Fatal(s)
	}
	check(t, h, "railroad", `{"name":"Coal Valley"}`, 201)
	loc := parse[layout.Location](t, check(t, h, "locations", `{"name":"Siding","kind":"Industry","x":3,"y":2}`, 201))
	c := parse[layout.Commodity](t, check(t, h, "commodities", `{"name":"Coal","unit":"tons"}`, 201))
	mine := parse[layout.Industry](t, check(t, h, "industries", encode(layout.Industry{Name: "Mine", LocationID: loc.ID, Produces: []string{c.ID}, Consumes: []string{}}), 201))
	plant := parse[layout.Industry](t, check(t, h, "industries", encode(layout.Industry{Name: "Plant", LocationID: loc.ID, Consumes: []string{c.ID}, Produces: []string{}}), 201))
	amount := 10.0
	config := economy.Setting{IndustryID: mine.ID, CommodityID: c.ID, Direction: "produces", Enabled: true, Quantity: &amount, Capacity: 25, Rate: 10}
	save := func(code int) {
		config.Revision = read().Clock.Revision
		checkMethod(t, h, "PUT", "economy/inventory", encode(config), code)
	}
	save(200)
	checkMethod(t, h, "PUT", "economy/inventory", encode(config), 409)
	config.IndustryID = plant.ID
	config.Direction = "consumes"
	config.Rate = 4
	config.Threshold = 6
	config.Target = 26
	save(400)
	config.Target = 20
	save(200)
	clock("advance", 1, 200)
	clock("advance", 59, 200)
	s := read()
	if s.Stocks[0].Quantity != 20 || s.Stocks[1].Quantity != 6 || s.Stocks[1].Demand != 14 || s.Stocks[1].Unit != "tons" {
		t.Fatal(s)
	}
	mine.Name = "Mine A"
	checkMethod(t, h, "PUT", "industries/"+mine.ID, encode(mine), 200)
	checkMethod(t, h, "DELETE", "industries/"+mine.ID+"?revision=2", "", 409)
	checkMethod(t, h, "PUT", "commodities/"+c.ID, `{"name":"Coal","unit":"kg","revision":1}`, 409)
	if read().Stocks[0].Quantity != 20 {
		t.Fatal("rename lost stock")
	}
	clock("settings", 0, 200)
	clock("resume", 0, 200)
	clock("advance", 1, 400)
	save(409)
	sim := economy.Store{DB: db}
	if _, err := db.Exec(ctx, "UPDATE simulation SET last_tick=now()-interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	if err := sim.Tick(ctx, economy.Change{Action: "tick"}); err != nil {
		t.Fatal(err)
	}
	if read().Stocks[0].Quantity <= 20 {
		t.Fatal("clock not advancing")
	}
	if err := sim.Tick(ctx, economy.Change{Action: "startup"}); err != nil {
		t.Fatal(err)
	}
	if read().Clock.Running {
		t.Fatal("offline progress enabled by default")
	}
	check(t, h, "economy/clock", encode(economy.Change{Action: "settings", Revision: read().Clock.Revision, Multiplier: 6, Offline: true, Date: "1954-06-04T08:00"}), 200)
	clock("resume", 0, 200)
	if _, err := db.Exec(ctx, "UPDATE simulation SET last_tick=now()-interval '10 minutes'"); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := sim.Tick(ctx, economy.Change{Action: "startup"}); err != nil {
			t.Fatal(err)
		}
	}
	clock("pause", 0, 200)
	if read().Clock.Date != "1954-06-04T09:00" {
		t.Fatal("catch-up repeated or missed", read())
	}
	clock("advance", 600, 200)
	db.Close()
	db, h = open()
	defer db.Close()
	s = read()
	if s.Stocks[0].Quantity != 25 || s.Stocks[1].Quantity != 0 || s.Stocks[1].Demand != 20 {
		t.Fatal(s)
	}
	config.Enabled = false
	config.Quantity = nil
	save(200)
	clock("advance", 60, 200)
	if read().Stocks[1].Demand != 0 {
		t.Fatal("disabled flow generated demand")
	}
	config.Remove = true
	save(200)
	if read().Stocks[1].Configured {
		t.Fatal("reset failed")
	}
}
