package layout

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestDemoDrawing(t *testing.T) {
	sql, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.Split(string(sql), "$plan$")
	if len(parts) != 3 {
		t.Fatal("expected one demo drawing")
	}
	var d Drawing
	if err := json.Unmarshal([]byte(parts[1]), &d); err != nil {
		t.Fatal(err)
	}
	if err := d.validate(); err != nil {
		t.Fatal(err)
	}
}
