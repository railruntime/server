// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
)

func TestRFID(t *testing.T) {
	db, _ := database(t)()
	defer db.Close()
	app := New(roster.Store{DB: db}, http.NotFoundHandler(), "railruntime-test-only")
	call := func(c *http.Cookie, method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		if c != nil {
			req.AddCookie(c)
		}
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		app.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: got %d want %d %v", method, path, w.Code, status, w.Body)
		}
		return w
	}
	login := func(body string) *http.Cookie { return call(nil, "POST", "session", body, 200).Result().Cookies()[0] }

	admin := login(`{"password":"railruntime-test-only"}`)
	call(admin, "POST", "railroad", `{"name":"North Valley"}`, 201)
	user := func(role string) *http.Cookie {
		body := fmt.Sprintf(`{"username":"%s-user","password":"a-test-password-only"}`, role)
		call(admin, "POST", "accounts", strings.TrimSuffix(body, "}")+`,"role":"`+role+`"}`, 201)
		return login(body)
	}
	op, viewer := user("operator"), user("viewer")
	call(nil, "GET", "rfid", "", 401)
	call(viewer, "GET", "rfid", "", 403)
	call(op, "PUT", "rfid/tags", "{}", 403)
	create := func(path, body string) string {
		return parse[struct{ ID string }](t, call(admin, "POST", path, body, 201).Body.Bytes()).ID
	}
	place := create("locations", `{"name":"West","kind":"Yard","x":1,"y":2}`)
	a := create("equipment", `{"kind":"Hopper","roadNumber":"11"}`)
	b := create("equipment", `{"kind":"Hopper","roadNumber":"12"}`)
	call(admin, "POST", "rfid/checkpoints", fmt.Sprintf(`{"id":"west","reader":"test","locationId":%q}`, place), 201)
	plan := parse[layout.Plan](t, call(op, "GET", "layout/plan", "", 200).Body.Bytes())
	segment := layout.Segment{Kind: "straight", B: layout.Point{X: 10}, Checkpoints: map[string]float64{"west": 0.25}}
	save := func(status int, segments ...layout.Segment) {
		t.Helper()
		plan.Drawing.Segments = segments
		body, err := json.Marshal(plan)
		if err != nil {
			t.Fatal(err)
		}
		call(op, "PUT", "layout/plan", string(body), status)
	}
	save(400, segment, segment)
	segment.Checkpoints["west"] = 1.2
	save(400, segment)
	segment.Checkpoints["west"] = 0.25
	segment.Checkpoints["unknown"] = 0.5
	save(409, segment)
	delete(segment.Checkpoints, "unknown")
	other := parse[layout.Network](t, call(admin, "POST", "layouts", `{"name":"Inner","siteId":"home","x":15,"y":8}`, 201).Body.Bytes())
	plan.Drawing.Segments = []layout.Segment{segment}
	cross, _ := json.Marshal(plan)
	call(op, "PUT", "layout/plan?layoutId="+other.ID, string(cross), 409)
	save(200, segment)
	saved := parse[layout.Plan](t, call(op, "GET", "layout/plan", "", 200).Body.Bytes())
	if saved.Drawing.Segments[0].Checkpoints["west"] != 0.25 {
		t.Fatal("checkpoint not saved")
	}
	assign := func(id, previous, next string, status int) {
		t.Helper()
		call(admin, "PUT", "rfid/tags", fmt.Sprintf(`{"equipmentId":%q,"previous":%q,"tag":%q}`, id, previous, next), status)
	}
	assign(a, "", "00A1", 200)
	assign(b, "", "BB", 200)
	assign(b, "BB", "00A1", 409)
	assign(a, "", "CC", 409)
	time.Sleep(3 * time.Millisecond)
	stamp := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	body := fmt.Sprintf(`{"format":"railruntime.rfid.sim.v1","reader":"test","checkpoint":"west","passageId":"3f8d9e55-100a-489c-88da-35b22a9f8701","observedAt":%q,"reads":["00A1","00A1","FFFF"]}`, stamp)
	post := func(data string, status int) { t.Helper(); call(op, "POST", "rfid/passages", data, status) }
	post(strings.Replace(body, "test", "bogus", 1), 400)
	post(strings.Replace(body, stamp, "2999-01-01T00:00:00.000Z", 1), 400)
	post(strings.Replace(body, "FFFF", "abc", 1), 400)
	changes := make(chan string, 1)
	app.mu.Lock()
	app.clients[changes] = false
	app.mu.Unlock()
	post(body, 201)
	if len(changes) != 1 || <-changes != "rfid" {
		t.Fatal("missing passage update")
	}
	assign(a, "00A1", "", 200)
	assign(b, "BB", "00A1", 200)
	if len(changes) != 1 || <-changes != "rfid" {
		t.Fatal("missing registry update")
	}
	post(body, 200)
	if len(changes) != 0 {
		t.Fatal("replay should not publish")
	}
	post(strings.Replace(body, "FFFF", "AAAA", 1), 409)
	post(strings.Replace(body, "8701", "8702", 1), 201)
	get := func() string { return call(op, "GET", "rfid", "", 200).Body.String() }
	data := get()
	if strings.Count(data, `"equipmentId":"`+a+`"`) != 2 || strings.Count(data, `["00A1","00A1","FFFF"]`) != 2 || strings.Contains(data, `"FFFF":`) {
		t.Fatal(data)
	}
	post(strings.Replace(strings.Replace(body, "8701", "8703", 1), `["00A1","00A1","FFFF"]`, "[]", 1), 201)
	// Record a crossing after assignments have changed. The original tag order
	// and ownership are determined by the crossing time, not the writer time.
	group := create("consists", fmt.Sprintf(`{"name":"Local","members":[%q,%q]}`, a, b))
	store := layout.Store{DB: db, LayoutID: "main"}
	input := layout.TrainInput{Route: "South", RFIDConsist: group, RFIDRevision: 2}
	if err := app.bindReaders(t.Context(), store, &input); err == nil {
		t.Fatal("stale consist accepted")
	}
	input.RFIDRevision = 1
	if err := app.bindReaders(t.Context(), store, &input); err != nil {
		t.Fatal(err)
	}
	at, _ := time.Parse(time.RFC3339Nano, stamp)
	input.Observe("west", at, true)
	take := func() trainObservation {
		t.Helper()
		select {
		case e := <-app.observations:
			return e
		default:
			t.Fatal("no crossing queued")
			return trainObservation{}
		}
	}
	event := take()
	persist := func() {
		t.Helper()
		if ok, err := recordObservation(t.Context(), roster.Store{DB: db}, event); !ok || err != nil {
			t.Fatal(ok, err)
		}
	}
	persist()
	if saved := get(); !strings.Contains(saved, `"simulatedRoute":"South"`) || !strings.Contains(saved, `["BB","00A1"]`) {
		t.Fatal(saved)
	}
	event.members = nil
	persist()
	if strings.Count(get(), `"reads":[]`) != 2 {
		t.Fatal(get())
	}
	input = layout.TrainInput{Cab: &layout.CabBinding{ID: "consist:" + group}, RFIDConsist: group}
	if app.bindReaders(t.Context(), store, &input) == nil {
		t.Fatal("cab identity override accepted")
	}
	input.RFIDConsist = ""
	if err := app.bindReaders(t.Context(), store, &input); err != nil {
		t.Fatal(err)
	}
	input.Observe("west", at, false)
	event = take()
	persist()
	if !strings.Contains(get(), `["00A1","BB"]`) {
		t.Fatal(get())
	}
	var count int
	if err := db.QueryRow(t.Context(), "SELECT (SELECT count(*) FROM movement)+count(*) FROM equipment WHERE location_id IS NOT NULL").Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
	// A replaced tag must never move old observations to its new owner.
	const sightings = "rfid/sightings"
	call(viewer, "GET", sightings, "", 403)
	call(op, "GET", sightings+"?equipmentId=bad", "", 400)
	history := func(id string) string { return call(op, "GET", sightings+"?equipmentId="+id, "", 200).Body.String() }
	if strings.Contains(history(b), `"tag":"00A1"`) || !strings.Contains(history(a), `"reads":2`) {
		t.Fatal(history(a), history(b))
	}
	car := create("equipment", `{"kind":"Hopper","roadNumber":"13"}`)
	assign(car, "", "FFFF", 200)
	if strings.TrimSpace(history(car)) != "[]" {
		t.Fatal(history(car))
	}
	east := create("locations", `{"name":"East","kind":"Yard","x":5,"y":6}`)
	call(admin, "POST", "rfid/checkpoints", fmt.Sprintf(`{"id":"east","reader":"test","locationId":%q}`, east), 201)
	time.Sleep(8 * time.Millisecond)
	observe := func(n int, checkpoint string, at time.Time) string {
		id := fmt.Sprintf("3f8d9e55-100a-489c-88da-%012d", n)
		post(fmt.Sprintf(`{"format":"railruntime.rfid.sim.v1","reader":"test","checkpoint":%q,"passageId":%q,"observedAt":%q,"reads":["FFFF","FFFF"]}`, checkpoint, id, at.UTC().Format("2006-01-02T15:04:05.000Z")), 201)
		return id
	}
	move := func(id, destination string, revision int, status int) {
		t.Helper()
		call(op, "POST", "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":%q,"revision":%d,"rfidPassageId":%q}`, car, destination, revision, id), status)
	}
	now := time.Now()
	latest := observe(1, "east", now.Add(-2*time.Millisecond))
	prior := observe(2, "west", now.Add(-4*time.Millisecond))
	type summary struct {
		PassageID               string
		Conflicting, Superseded bool
	}
	current := func() summary {
		return parse[map[string]summary](t, call(op, "GET", sightings, "", 200).Body.Bytes())[car]
	}
	if current().PassageID != latest {
		t.Fatal(current())
	}
	earlier := call(op, "GET", sightings+"?equipmentId="+car+"&before="+latest, "", 200).Body.String()
	if !strings.Contains(earlier, prior) || strings.Contains(earlier, latest) {
		t.Fatal(earlier)
	}
	move(prior, place, 0, 409)
	move(latest, place, 0, 409)
	observe(3, "west", now.Add(-2*time.Millisecond))
	if !current().Conflicting {
		t.Fatal(current())
	}
	move(current().PassageID, place, 0, 409)
	last := observe(4, "east", now)
	move(last, east, 0, 201)
	if !current().Superseded {
		t.Fatal(current())
	}
	move(last, east, 0, 409)
	if !strings.Contains(call(op, "GET", "movements", "", 200).Body.String(), last) {
		t.Fatal("missing sighting reference")
	}
	call(op, "POST", "movements", fmt.Sprintf(`{"equipmentId":%q,"destination":%q,"revision":1}`, car, place), 201)
	move(last, east, 2, 409)
}
