package httpapi

import (
	"encoding/json"
	"fmt"
	"github.com/railruntime/server/internal/layout"
	"net/http"
	"testing"
)

func parse[T any](t *testing.T, b []byte) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return v
}
func exerciseLayout(t *testing.T, h http.Handler, id string) {
	t.Helper()
	loc := func(name string, x int) string { return fmt.Sprintf(`{"name":%q,"kind":"Yard","x":%d,"y":2}`, name, x) }
	a := parse[layout.Location](t, check(t, h, "locations", loc("East", 1), 201))
	b := parse[layout.Location](t, check(t, h, "locations", loc("West", 4), 201))
	check(t, h, "locations", loc("east", 2), 409)
	check(t, h, "locations", loc("X", 4), 409)
	check(t, h, "locations", loc("Unknown", 3), 400)
	track := func(a, b string) string { return fmt.Sprintf(`{"name":"Main","a":%q,"b":%q}`, a, b) }
	link := parse[layout.Track](t, check(t, h, "tracks", track(a.ID, b.ID), 201))
	if link.Color == nil || *link.Color != "#384452" || link.Bend == nil || *link.Bend != 0 || link.ShowLabel == nil || *link.ShowLabel {
		t.Fatal(link)
	}
	style := func(color string, bend int) string {
		return fmt.Sprintf(`{"name":"Main","a":%q,"b":%q,"color":%q,"bend":%d,"showLabel":true}`, a.ID, b.ID, color, bend)
	}
	checkMethod(t, h, "PUT", "tracks/"+link.ID, style("red", 10), 400)
	checkMethod(t, h, "PUT", "tracks/"+link.ID, style("#056b71", 101), 400)
	checkMethod(t, h, "PUT", "tracks/"+link.ID, style("#056b71", -50), 200)
	check(t, h, "tracks", track(b.ID, a.ID), 409)
	check(t, h, "tracks", track(a.ID, a.ID), 400)
	checkMethod(t, h, "PUT", "tracks/"+link.ID, track(b.ID, a.ID), 200)
	checkMethod(t, h, "DELETE", "locations/"+a.ID, "", 409)
	state := parse[layout.Map](t, check(t, h, "layout", "", 200))
	if len(state.Tracks) != 1 || state.Tracks[0].A != b.ID || len(state.Positions) != 2 {
		t.Fatal(state)
	}
	saved := state.Tracks[0]
	if saved.Color == nil || *saved.Color != "#056b71" || saved.Bend == nil || *saved.Bend != -50 || saved.ShowLabel == nil || !*saved.ShowLabel {
		t.Fatal("update lost track styling")
	}
	move := func(dest string, rev, code int) {
		check(t, h, "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":%q,"revision":%d,"note":"local"}`, id, dest, rev), code)
	}
	move(a.ID, 0, 201)
	move(b.ID, 0, 409)
	move(a.ID, 1, 400)
	move("missing", 1, 404)
	move(b.ID, 1, 201)
	checkMethod(t, h, "DELETE", "tracks/"+link.ID, "", 200)
	checkMethod(t, h, "DELETE", "locations/"+b.ID, "", 409)
	checkMethod(t, h, "PUT", "locations/"+b.ID, loc("North", 4), 200)
	move("", 2, 201)
	checkMethod(t, h, "DELETE", "locations/"+b.ID, "", 200)
	history := parse[[]layout.Movement](t, check(t, h, "movements?equipmentId="+id, "", 200))
	if len(history) != 3 || history[0].Origin != "North" || history[0].Destination != "Unknown" || history[1].Destination != "West" || history[2].Origin != "Unknown" || history[2].Source != "manual" {
		t.Fatal(history)
	}
	move(a.ID, 3, 201)
}
