package httpapi

import (
	"fmt"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
	"testing"
)

func TestMaintenance(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	car := parse[roster.Equipment](t, check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"42"}`, 201))
	item := "equipment/" + car.ID
	path := item + "/maintenance"
	check(t, h, path+"?before=0", "", 400)
	check(t, h, path, `{"kind":"Status"}`, 400)
	check(t, h, path, `{"kind":"Inspection","inspectionDays":-1,"performed":"2024-02-28","outOfService":true,"serviceRevision":0}`, 400)
	const inspection = `{"kind":"Inspection","inspectionDays":2,"performed":"2024-02-28","outOfService":true,"serviceRevision":0,"notes":"Brake check"}`
	state := parse[roster.ServiceState](t, check(t, h, path, inspection, 201))
	if state.Next != "2024-03-01" || !state.Out || state.Revision != 1 {
		t.Fatal(state)
	}
	check(t, h, path, inspection, 409)
	train := fmt.Sprintf(`{"name":"Local","members":[%q]}`, car.ID)
	check(t, h, "consists", train, 409)
	updated := parse[roster.Equipment](t, checkMethod(t, h, "PUT", item, `{"kind":"Hopper","roadNumber":"43"}`, 200))
	if updated.ServiceState != state {
		t.Fatal(updated)
	}
	repair := parse[roster.ServiceState](t, check(t, h, path, `{"kind":"Repair","performed":"2024-03-02","outOfService":false,"serviceRevision":1}`, 201))
	if repair.Next != state.Next || repair.Out {
		t.Fatal(repair)
	}
	c := parse[layout.Consist](t, check(t, h, "consists", train, 201))
	check(t, h, path, `{"kind":"Status","performed":"2024-03-03","outOfService":true,"serviceRevision":2}`, 201)
	saved := parse[layout.Consist](t, checkMethod(t, h, "PUT", "consists/"+c.ID, fmt.Sprintf(`{"name":"Local 2","members":[%q],"revision":%d}`, car.ID, c.Revision), 200))
	checkMethod(t, h, "DELETE", fmt.Sprintf("consists/%s?revision=%d", saved.ID, saved.Revision), "", 200)
	reset := parse[roster.ServiceState](t, check(t, h, path, `{"kind":"Inspection","performed":"2024-03-04","outOfService":false,"inspectionDays":0,"serviceRevision":3}`, 201))
	if reset.Next != "" || reset.Days != 0 || reset.Out {
		t.Fatal(reset)
	}
	checkMethod(t, h, "DELETE", item, "", 200)
	history := parse[[]roster.Record](t, check(t, h, path+"?before=3", "", 200))
	if len(history) != 2 || history[1].Label != "Hopper 42" || history[0].Label != "Hopper 43" || history[1].Notes != "Brake check" {
		t.Fatal(history)
	}
}
