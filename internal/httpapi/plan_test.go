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
}
