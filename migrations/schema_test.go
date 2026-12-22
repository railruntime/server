package migrations

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStartupMatchesSQLFiles(t *testing.T) {
	files, err := filepath.Glob("*.sql")
	if err != nil {
		t.Fatal(err)
	}
	var schema strings.Builder
	for _, name := range files {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		schema.Write(data)
	}
	if schema.String() != Roster {
		t.Fatal("startup schema must include all migration files in order")
	}
}
