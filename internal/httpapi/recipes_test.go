// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/railruntime/server/internal/economy"
)

func TestProductionRecipe(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	ctx := t.Context()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, string(demo)); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `INSERT INTO commodity(railroad_id,name,unit) SELECT id,n,'tons' FROM railroad CROSS JOIN (VALUES('Ore'),('Steel')) x(n);
 INSERT INTO industry_flow SELECT i.id,c.id,CASE c.name WHEN 'Ore' THEN 'consumes' ELSE 'produces' END
 FROM industry i CROSS JOIN commodity c WHERE i.name='River Power' AND c.name IN ('Ore','Steel');
 INSERT INTO inventory(industry_id,commodity_id,direction,enabled,capacity,quantity60,rate,threshold,target)
 SELECT f.industry_id,c.id,f.direction,true,10,CASE c.name WHEN 'Ore' THEN 180 ELSE 0 END,
 CASE c.name WHEN 'Ore' THEN 6 ELSE 9 END,0,0 FROM industry_flow f JOIN commodity c ON f.commodity_id=c.id WHERE c.name IN ('Ore','Steel')`)
	if err != nil {
		t.Fatal(err)
	}
	enc := func(v any) string {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	state := func() economy.State { return parse[economy.State](t, check(t, h, "economy", "", 200)) }
	stocks := func() map[string]economy.Stock {
		out := map[string]economy.Stock{}
		for _, v := range state().Stocks {
			if v.Industry == "River Power" {
				out[v.Commodity] = v
			} else {
				out["mine"] = v
			}
		}
		return out
	}
	v := stocks()
	r := economy.Recipe{Revision: state().Clock.Revision, IndustryID: v["Ore"].IndustryID, Inputs: []string{v["Ore"].CommodityID, v["Coal"].CommodityID}, Outputs: []string{v["Steel"].CommodityID}}
	save := func(status int) { t.Helper(); checkMethod(t, h, "PUT", "economy/recipe", enc(r), status) }
	clock := func(a string, m int) {
		t.Helper()
		check(t, h, "economy/clock", enc(economy.Change{Revision: state().Clock.Revision, Action: a, Minutes: m}), 200)
	}
	other := parse[economy.Definition](t, check(t, h, "economies", `{"name":"Elsewhere"}`, 201))
	outside := r
	outside.Revision = parse[economy.State](t, check(t, h, "economy?economyId="+other.ID, "", 200)).Clock.Revision
	checkMethod(t, h, "PUT", "economy/recipe?economyId="+other.ID, enc(outside), 400)
	r.Inputs = append(r.Inputs, r.Inputs[0])
	save(400)
	r.Inputs = r.Inputs[:2]
	save(200)
	save(409)
	v = stocks()
	if v["Ore"].FlowMinutes != 30 || v["Ore"].SuppliedMinutes != 30 || v["Steel"].FlowMinutes != 60 || v["mine"].FlowMinutes != 0 {
		t.Fatal("unexpected input forecast", v)
	}
	clock("resume", 0)
	r.Revision = state().Clock.Revision
	save(409)
	clock("pause", 0)
	assertRuntime := func(enabled, productive int64) {
		t.Helper()
		rows := state().Runtime
		if len(rows) != 1 || rows[0].IndustryID != r.IndustryID || rows[0].EnabledMinutes != enabled || rows[0].ProductiveMinutes != productive {
			t.Fatal(rows)
		}
	}
	clock("advance", 1)
	clock("advance", 59)
	assertRuntime(60, 30)
	if len(parse[economy.State](t, check(t, h, "economy?economyId="+other.ID, "", 200)).Runtime) != 0 {
		t.Fatal("runtime leaked across economies")
	}
	v = stocks()
	if v["mine"].Quantity != 192 || v["Ore"].Quantity != 0 || !v["Ore"].Blocked || v["Coal"].Quantity != 14 || v["Steel"].Quantity != 4.5 {
		t.Fatal(v)
	}
	setting := economy.Setting{IndustryID: r.IndustryID, CommodityID: v["Ore"].CommodityID, Direction: "consumes", Capacity: 10, Rate: 6, Remove: true}
	edit := func(status int) {
		t.Helper()
		setting.Revision = state().Clock.Revision
		checkMethod(t, h, "PUT", "economy/inventory", enc(setting), status)
	}
	edit(400)
	q := 10.0
	setting.Remove = false
	setting.Quantity = &q
	edit(200)
	clock("advance", 60)
	if stocks()["Steel"].Quantity != 4.5 || stocks()["Ore"].SuppliedMinutes != 0 {
		t.Fatal("disabled input did not halt recipe")
	}
	assertRuntime(60, 30)
	setting.Enabled = true
	edit(200)
	if stocks()["Steel"].FlowMinutes != 36 {
		t.Fatal("output space should allow only 36 more minutes")
	}
	clock("advance", 525600)
	v = stocks()
	if !v["Steel"].Blocked || v["Steel"].Quantity != 9.9 || v["Ore"].Quantity != 6.4 || v["Coal"].Quantity != 6.8 {
		t.Fatal(v)
	}
	r.Revision = state().Clock.Revision
	r.Inputs = []string{}
	r.Outputs = []string{}
	save(200)
	clock("advance", 60)
	v = stocks()
	assertRuntime(525660, 66)
	if v["Steel"].Linked || v["Steel"].Quantity != 10 || v["Coal"].Quantity != 0 {
		t.Fatal(v)
	}
}
