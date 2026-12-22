// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/railruntime/server/internal/layout"
)

func TestSiteIsolation(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	site := parse[layout.Site](t, check(t, h, "sites", `{"name":"Garage"}`, 201))
	check(t, h, "sites", `{"name":"garage"}`, 409)
	checkMethod(t, h, "PUT", "sites/"+site.ID, `{"revision":1,"name":"Shop"}`, 200)
	checkMethod(t, h, "PUT", "sites/"+site.ID, `{"revision":1,"name":"Stale"}`, 409)
	check(t, h, "layouts", `{"name":"Bad","siteId":"absent"}`, 409)
	inner := parse[layout.Network](t, check(t, h, "layouts", `{"name":"Inner","siteId":"home","x":15,"y":8}`, 201))
	query := "?layoutId=" + inner.ID
	check(t, h, "layout/plan?layoutId=missing", "", 404)
	a := parse[layout.Location](t, check(t, h, "locations", `{"name":"Mine","kind":"Yard","x":1,"y":1}`, 201))
	b := parse[layout.Location](t, check(t, h, "locations"+query, `{"name":"Mill","kind":"Yard","x":1,"y":1}`, 201))
	if b.LayoutID != inner.ID || a.LayoutID != "main" {
		t.Fatal(a, b)
	}
	checkMethod(t, h, "DELETE", "locations/"+a.ID+query, "", 404)
	checkMethod(t, h, "PUT", "locations/"+b.ID, `{"name":"Outside","kind":"Yard"}`, 404)
	check(t, h, "tracks"+query, fmt.Sprintf(`{"a":%q,"b":%q,"name":"Cross"}`, a.ID, b.ID), 404)
	p := parse[layout.Plan](t, check(t, h, "layout/plan", "", 200))
	p.Drawing.Segments = []layout.Segment{{Kind: "straight", Block: "Yard", Section: "West", B: layout.Point{X: 48}}}
	p.Drawing.Pins[a.ID] = layout.Point{X: 10}
	main, _ := json.Marshal(p)
	checkMethod(t, h, "PUT", "layout/plan", string(main), 200)
	checkMethod(t, h, "PUT", "layout/plan"+query, string(main), 409)
	p.Drawing.Pins = map[string]layout.Point{b.ID: {X: 12}}
	plan, _ := json.Marshal(p)
	checkMethod(t, h, "PUT", "layout/plan"+query, string(plan), 200)
	checkMethod(t, h, "PUT", "layout/detection"+query, `{"revision":1,"block":"Yard","section":"West","state":"occupied"}`, 200)
	move := fmt.Sprintf(`{"revision":1,"name":"Inner","siteId":%q,"x":10}`, site.ID)
	checkMethod(t, h, "PUT", "layouts/"+inner.ID, move, 200)
	checkMethod(t, h, "PUT", "layouts/"+inner.ID, move, 409)
	for key, want := range map[string]string{"": "unknown", query: "occupied"} {
		got := parse[layout.Detection](t, check(t, h, "layout/detection"+key, "", 200))
		if len(got.Blocks) != 1 || got.Blocks[0].State != want {
			t.Fatal(got)
		}
	}
	db.Close()
	next, app := open()
	defer next.Close()
	m := parse[layout.Map](t, check(t, app, "layout", "", 200))
	if len(m.Layouts) != 2 || len(m.Sites) != 2 || m.Layouts[0].SiteID != site.ID || m.Layouts[0].X != 10 {
		t.Fatal(m)
	}
	for key, id := range map[string]string{"": a.ID, query: b.ID} {
		got := parse[layout.Plan](t, check(t, app, "layout/plan"+key, "", 200))
		if got.Revision != 1 || got.Drawing.Pins[id].X == 0 {
			t.Fatal(got)
		}
	}
}

func TestUpgradeSinglePlan(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	loc := parse[layout.Location](t, check(t, h, "locations", `{"name":"Mine","kind":"Yard"}`, 201))
	// Recreate the pre-sites schema inside this test's private schema.
	_, err := db.Exec(t.Context(), `DROP VIEW industry_economy; ALTER TABLE location DROP COLUMN layout_id;
 DROP TABLE track_layout,site;
 UPDATE railroad SET physical_plan='{"width":120,"height":40}',plan_background='image',plan_revision=7`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	next, app := open()
	defer next.Close()
	m := parse[layout.Map](t, check(t, app, "layout", "", 200))
	p := parse[layout.Plan](t, check(t, app, "layout/plan", "", 200))
	if len(m.Locations) != 1 || m.Locations[0].ID != loc.ID || m.Locations[0].LayoutID != "main" || p.Drawing.Width != 120 || p.Revision != 7 || string(p.Image) != "image" {
		t.Fatal(m, p)
	}
}
