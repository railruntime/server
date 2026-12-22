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
	if readings().Blocks[0].State != "unknown" {
		t.Fatal("old reading reused")
	}
	p = read()
	p.Drawing.Turnouts[0].Branch = 3
	put(400)
}
