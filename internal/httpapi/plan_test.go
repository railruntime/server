package httpapi

import (
	"bytes"
	"encoding/json"
	"github.com/railruntime/server/internal/layout"
	"image"
	"image/png"
	"testing"
)

func TestPhysicalPlan(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	check(t, h, "railroad", `{"name":"Valley"}`, 201)
	read := func() layout.Plan { return parse[layout.Plan](t, check(t, h, "layout/plan", "", 200)) }
	p := read()
	put := func(status int) {
		b, err := json.Marshal(p)
		if err != nil {
			t.Fatal(err)
		}
		checkMethod(t, h, "PUT", "layout/plan", string(b), status)
	}
	p.Drawing.Segments = []layout.Segment{{Kind: "straight", B: layout.Point{X: 48, Y: 2}}}
	put(200)
	put(409)
	a := parse[layout.Location](t, check(t, h, "locations", `{"name":"Yard","kind":"Yard"}`, 201))
	check(t, h, "locations", `{"name":"Mine","kind":"Industry"}`, 201)
	p = read()
	p.Drawing.Pins[a.ID] = layout.Point{X: 12, Y: 5}
	p.Image = []byte("bad image")
	put(400)
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	p.Image = buf.Bytes()
	put(200)
	p = read()
	if !bytes.Equal(p.Image, buf.Bytes()) || p.Drawing.Pins[a.ID].X != 12 || len(p.Drawing.Segments) != 1 {
		t.Fatal("plan not restored")
	}
	p.Image = nil
	p.Drawing.Segments[0].B.X = 1000
	put(400)
	p.Drawing.Segments[0].B.X = 40
	delete(p.Drawing.Pins, a.ID)
	put(200)
	if read().Image != nil {
		t.Fatal("background still present")
	}
	checkMethod(t, h, "DELETE", "locations/"+a.ID, "", 200)
	if len(read().Drawing.Segments) != 1 {
		t.Fatal("location deletion removed track")
	}
	p = read()
	b := p.Drawing.Segments[0].B
	p.Drawing.Segments = append(p.Drawing.Segments, layout.Segment{Kind: "straight", A: b, B: layout.Point{X: 80, Y: 2}}, layout.Segment{Kind: "straight", A: b, B: layout.Point{X: 70, Y: 20}})
	p.Drawing.Segments[0].Block = "Main"
	p.Drawing.Segments[0].Section = "West"
	p.Drawing.Routes = []layout.Route{{Name: "Diverge", Entries: []int{0, 4}, AllowUnassigned: true}, {Name: "Through", Entries: []int{0, 2}, AllowUnassigned: true}}
	p.Drawing.Turnouts = []layout.Turnout{{Name: "J1", Common: 1, Through: 2, Branch: 4, Position: "reverse"}}
	put(200)
	stored := read()
	readings := func() layout.Detection { return parse[layout.Detection](t, check(t, h, "layout/detection", "", 200)) }
	if got := readings(); len(got.Blocks) != 1 || got.Blocks[0].State != "unknown" {
		t.Fatal(got)
	}
	data, err := json.Marshal(layout.DetectorInput{Revision: stored.Revision, Block: "Main", Section: "West", State: "occupied"})
	if err != nil {
		t.Fatal(err)
	}
	checkMethod(t, h, "PUT", "layout/detection", string(data), 200)
	checkMethod(t, h, "PUT", "layout/detection", string(data), 409)
	if readings().Blocks[0].State != "occupied" {
		t.Fatal("lost reading")
	}
	move := func(name, pos string, status int) {
		payload, _ := json.Marshal(layout.TurnoutInput{Revision: stored.Revision, Version: 1, Name: name, Position: pos})
		checkMethod(t, h, "PUT", "layout/turnout", string(payload), status)
	}
	move("J1", "bad", 400)
	move("bad", "normal", 400)
	move("J1", "normal", 200)
	move("J1", "reverse", 409)
	if got := readings(); got.Positions["J1"] != "normal" || got.Blocks[0].State != "occupied" || read().Drawing.Turnouts[0].Position != "reverse" {
		t.Fatal(got)
	}
	command := func(path, name, pos string, release bool, status int) {
		t.Helper()
		got := readings()
		input := map[string]any{"revision": stored.Revision, "version": got.Version, "name": name}
		if pos != "" {
			input["position"] = pos
		}
		if release {
			input["release"] = true
		}
		payload, _ := json.Marshal(input)
		checkMethod(t, h, "PUT", "layout/"+path, string(payload), status)
		if status != 200 && readings().Version != got.Version {
			t.Fatal("rejected write changed simulation")
		}
	}
	setReading := func(state string) {
		payload, _ := json.Marshal(layout.DetectorInput{Revision: stored.Revision, Version: readings().Version, Block: "Main", Section: "West", State: state})
		checkMethod(t, h, "PUT", "layout/detection", string(payload), 200)
	}
	command("route", "Diverge", "", false, 409)
	setReading("unknown")
	command("route", "Diverge", "", false, 409)
	setReading("clear")
	command("route", "Diverge", "", false, 200)
	command("route", "Through", "", false, 409)
	command("turnout", "J1", "normal", false, 409)
	p = stored
	put(409)
	setReading("occupied")
	command("route", "Diverge", "", true, 409)
	if got := readings(); got.LockedTurnouts["J1"] != "Diverge" || !got.Interlocking["Diverge"].Locked || got.Positions["J1"] != "reverse" {
		t.Fatal(got)
	}
	setReading("clear")
	command("route", "Diverge", "", true, 200)
	command("route", "Diverge", "", true, 409)
	if got := readings(); len(got.LockedTurnouts) != 0 || got.Positions["J1"] != "reverse" {
		t.Fatal(got)
	}
	command("turnout", "J1", "normal", false, 200)
	start := 0
	payload, err := json.Marshal(layout.TraceRequest{Drawing: stored.Drawing, Start: &start})
	if err != nil {
		t.Fatal(err)
	}
	trace := parse[layout.Trace](t, check(t, h, "layout/trace", string(payload), 200))
	if len(trace.Segments) != 2 || trace.Segments[1] != 2 || trace.Reason != "end" || read().Revision != stored.Revision {
		t.Fatal(trace)
	}
	p = stored
	put(200)
	if got := readings(); got.Blocks[0].State != "unknown" || got.Positions["J1"] != "reverse" {
		t.Fatal("old reading reused")
	}
	p = read()
	p.Drawing.Turnouts[0].Branch = 3
	put(400)
}
