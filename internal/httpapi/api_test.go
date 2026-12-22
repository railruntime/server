package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/roster"
	"github.com/railruntime/server/migrations"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRejectedRequests(t *testing.T) {
	h := new(Server).routes(roster.Store{}, http.NotFoundHandler())
	for _, tc := range []struct {
		path, body string
		status     int
	}{
		{"railroad", `{"name":"  "}`, 400},
		{"equipment", `{"kind":"Hopper","roadNumber":" "}`, 400},
		{"equipment", `{"kind":"","roadNumber":"204"}`, 400},
		{"railroad", `{"unknown":true}`, 400},
		{"railroad", `{"name":"Valley"}{}`, 400},
		{"railroad", strings.Repeat(" ", 5000), 400},
	} {
		check(t, h, tc.path, tc.body, tc.status)
	}
}

func check(t *testing.T, h http.Handler, path, body string, status int) []byte {
	t.Helper()
	method := "POST"
	if body == "" {
		method = "GET"
	}
	return checkMethod(t, h, method, path, body, status)
}
func checkMethod(t *testing.T, h http.Handler, method, path, body string, status int) []byte {
	t.Helper()
	req := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != status {
		t.Fatalf("%s got %d want %d: %s", path, w.Code, status, w.Body)
	}
	return w.Body.Bytes()
}

func database(t *testing.T) func() (*pgxpool.Pool, http.Handler) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	schema := fmt.Sprintf("roster_test_%d", time.Now().UnixNano())
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	return func() (*pgxpool.Pool, http.Handler) {
		cfg := admin.Config()
		cfg.ConnConfig.RuntimeParams["search_path"] = schema
		db, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec(ctx, migrations.Roster); err != nil {
			db.Close()
			t.Fatal(err)
		}
		return db, new(Server).routes(roster.Store{DB: db}, http.NotFoundHandler())
	}
}
func TestPersistence(t *testing.T) {
	open := database(t)
	read := func(h http.Handler) roster.Roster {
		var r roster.Roster
		if err := json.Unmarshal(check(t, h, "roster", "", 200), &r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	db, h := open()
	defer db.Close()
	if r := read(h); r.Railroad != nil || r.Equipment == nil || len(r.Equipment) != 0 {
		t.Fatal(r)
	}
	check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"204"}`, 409)
	check(t, h, "railroad", `{"name":"North Valley"}`, 201)
	check(t, h, "railroad", `{"name":"Another"}`, 409)
	check(t, h, "equipment", `{"kind":"Locomotive","roadNumber":"2026"}`, 201)
	check(t, h, "equipment", `{"kind":"Hopper","roadNumber":"0204"}`, 201)
	check(t, h, "equipment", `{"kind":"Hopper","roadNumber":" "}`, 400)
	before := read(h)
	if before.Railroad == nil || before.Railroad.ID == "" || len(before.Equipment) != 2 || before.Equipment[0].Number != "0204" || before.Equipment[0].ID == before.Equipment[1].ID {
		t.Fatal(before)
	}
	id := before.Equipment[0].ID
	exerciseLayout(t, h, id)
	checkMethod(t, h, "PUT", "equipment/"+id, `{"kind":"Boxcar","roadNumber":"2026","reportingMark":"PRR","manufacturer":"Lionel","classification":"Double door","notes":"New wheels"}`, 200)
	checkMethod(t, h, "PUT", "equipment/"+id, `{"kind":"","roadNumber":"0204"}`, 400)
	checkMethod(t, h, "PUT", "equipment/"+id, `{"kind":"Boxcar","roadNumber":"2026","notes":"`+strings.Repeat("a", 2001)+`"}`, 400)
	updated := read(h)
	item := updated.Equipment[0]
	if item.ReportingMark != "PRR" || item.Manufacturer != "Lionel" || item.Classification != "Double door" || item.Notes != "New wheels" {
		t.Fatal(item)
	}
	if updated.Equipment[0].ID != id || updated.Equipment[0].Kind != "Boxcar" || updated.Equipment[0].Number != "2026" || updated.Equipment[1] != before.Equipment[1] {
		t.Fatal(updated)
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	payload := func(photo []byte) string {
		body, err := json.Marshal(roster.Input{Fields: item.Fields, Photo: photo})
		if err != nil {
			t.Fatal(err)
		}
		return string(body)
	}
	path := "equipment/" + id
	checkMethod(t, h, "PUT", path, payload([]byte("bad image")), 400)
	checkMethod(t, h, "PUT", path, payload(buf.Bytes()), 200)
	before = read(h)
	version := before.Equipment[0].PhotoVersion
	if version == "" {
		t.Fatal("missing photo")
	}
	checkMethod(t, h, "PUT", path, payload(nil), 200)
	db.Close()
	db, h = open()
	defer db.Close()
	if after := read(h); !reflect.DeepEqual(before, after) {
		t.Fatal(after)
	}
	state := parse[layout.Map](t, check(t, h, "layout", "", 200))
	found := false
	for _, pos := range state.Positions {
		if pos.EquipmentID == id && pos.LocationID != "" && pos.Revision == 4 {
			found = true
		}
	}
	if !found {
		t.Fatal(state)
	}
	if photo := check(t, h, path+"/photo", "", 200); !bytes.Equal(photo, buf.Bytes()) {
		t.Fatal("photo changed")
	}
	checkMethod(t, h, "PUT", path, payload([]byte{}), 200)
	check(t, h, path+"/photo", "", 404)
	if read(h).Equipment[0].PhotoVersion != "" {
		t.Fatal("photo version retained")
	}
	checkMethod(t, h, "PUT", path, payload(buf.Bytes()), 200)
	checkMethod(t, h, "DELETE", path, "", 200)
	if len(parse[[]layout.Movement](t, check(t, h, "movements", "", 200))) != 4 {
		t.Fatal("history lost")
	}
	check(t, h, path+"/photo", "", 404)
	checkMethod(t, h, "DELETE", "equipment/"+id, "", 404)
	checkMethod(t, h, "PUT", "equipment/"+id, `{"kind":"Hopper","roadNumber":"2026"}`, 404)
	if remaining := read(h); len(remaining.Equipment) != 1 || remaining.Equipment[0] != before.Equipment[1] {
		t.Fatal(remaining)
	}
}

func TestSession(t *testing.T) {
	const password = "example-only-123456"
	h := New(roster.Store{}, http.NotFoundHandler(), password)
	check(t, h, "roster", "", 401)
	check(t, h, "consists", "{}", 401)
	check(t, h, "consists/test/movements", "{}", 401)
	check(t, h, "equipment/test/photo", "", 401)
	checkMethod(t, h, "DELETE", "equipment/test", "", 401)
	checkMethod(t, h, "PUT", "equipment/test", "", 401)
	check(t, h, "session", `{"password":"wrong"}`, 401)
	req := httptest.NewRequest("POST", "/api/session", strings.NewReader(`{"password":"`+password+`"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatal(w.Code)
	}
	c := w.Result().Cookies()[0]
	if !c.HttpOnly || c.SameSite != http.SameSiteStrictMode {
		t.Fatal("cookie attributes")
	}
	for _, step := range []struct {
		method, path string
		code         int
	}{
		{"POST", "equipment", 415}, {"DELETE", "session", 200}, {"POST", "equipment", 401},
	} {
		r := httptest.NewRequest(step.method, "/api/"+step.path, nil)
		r.AddCookie(c)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		if rec.Code != step.code {
			t.Fatal(rec.Code)
		}
	}
}

func TestRailroadSettings(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	r := parse[roster.Railroad](t, check(t, h, "railroad", `{"name":"Valley"}`, 201))
	if r.Advance != 60 || r.Load != 15 || r.Unload != 10 {
		t.Fatal(r)
	}
	save := func(v roster.Railroad, status int) []byte {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return checkMethod(t, h, "PUT", "railroad", string(b), status)
	}
	checkMethod(t, h, "PUT", "railroad", `{"name":"Lost","advanceMinutes":2}`, 400)
	invalid := r
	invalid.Advance = 0
	save(invalid, 400)
	invalid = r
	invalid.Load = 525601
	save(invalid, 400)
	invalid = r
	invalid.Name = " "
	save(invalid, 400)
	r.Name = "  New Valley "
	r.Advance = 90
	r.Load = 0
	r.Unload = 20
	updated := parse[roster.Railroad](t, save(r, 200))
	save(r, 409)
	r.Name = "New Valley"
	r.Revision++
	got := parse[roster.Roster](t, check(t, h, "roster", "", 200))
	if updated != r || *got.Railroad != r {
		t.Fatal(updated, got)
	}
}
