package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/layout"
	"testing"
)

func TestIndustries(t *testing.T) {
	open := database(t)
	db, h := open()
	defer db.Close()
	check(t, h, "commodities", `{"name":"Coal"}`, 409)
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	loc := parse[layout.Location](t, check(t, h, "locations", `{"name":"East","kind":"Siding","x":1,"y":1}`, 201))
	coal := parse[layout.Commodity](t, check(t, h, "commodities", `{"name":" Coal "}`, 201))
	check(t, h, "commodities", `{"name":"coal"}`, 409)
	body := func(id string) string {
		return fmt.Sprintf(`{"name":"Mine","locationId":%q,"produces":[%q],"consumes":[],"revision":1}`, loc.ID, id)
	}
	mine := parse[layout.Industry](t, check(t, h, "industries", body(coal.ID), 201))
	check(t, h, "industries", body(coal.ID), 409)
	path := "industries/" + mine.ID
	checkMethod(t, h, "PUT", path, body("missing"), 400)
	checkMethod(t, h, "DELETE", "locations/"+loc.ID, "", 409)
	checkMethod(t, h, "DELETE", "commodities/"+coal.ID+"?revision=1", "", 409)
	checkMethod(t, h, "PUT", "commodities/"+coal.ID, `{"name":"Thermal coal","revision":1}`, 200)
	db.Close()
	db, h = open()
	defer db.Close()
	snapshot := func() layout.Map { return parse[layout.Map](t, check(t, h, "layout", "", 200)) }
	m := snapshot()
	if len(m.Industries) != 1 || m.Industries[0].Revision != 1 || m.Industries[0].Produces[0] != coal.ID || m.Commodities[0].Name != "Thermal coal" {
		t.Fatal(m)
	}
	checkMethod(t, h, "PUT", path, fmt.Sprintf(`{"name":"Plant","locationId":%q,"produces":[],"consumes":[%q],"revision":1}`, loc.ID, coal.ID), 200)
	checkMethod(t, h, "PUT", path, body(coal.ID), 409)
	i := snapshot().Industries[0]
	if len(i.Produces) != 0 || i.Consumes[0] != coal.ID {
		t.Fatal(i)
	}
	checkMethod(t, h, "DELETE", path+"?revision=1", "", 409)
	checkMethod(t, h, "DELETE", path+"?revision=2", "", 200)
	checkMethod(t, h, "DELETE", "commodities/"+coal.ID+"?revision=2", "", 200)
	if len(snapshot().Locations) != 1 {
		t.Fatal("lost siding")
	}
}
