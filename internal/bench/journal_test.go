// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestJournalReplayAndConflicts(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires PostgreSQL")
	}
	ctx := t.Context()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(ctx, `CREATE TEMP TABLE bench_cursor(device text,stream text,last_seq bigint DEFAULT 0, PRIMARY KEY(device,stream));
 CREATE TEMP TABLE bench_journal(id bigserial,device text,observed timestamptz,message text);
 CREATE TEMP TABLE locomotive_event(equipment_id text,observed timestamptz,source text,message text);
 CREATE TEMP TABLE bench_binding(device text,equipment_id text,assigned_at timestamptz);
 CREATE TEMP TABLE equipment(id text,throttle_profile jsonb,throttle_performance jsonb,speed_calibration jsonb);
 INSERT INTO equipment(id) VALUES('engine');
 INSERT INTO bench_binding VALUES('test','engine',now()-interval '1 hour')`)
	if err != nil {
		t.Fatal(err)
	}
	var defaults Configuration
	defaults.SetDefaults()
	profile := defaults.ID("engine")
	now := time.Now()
	page := []journalEntry{
		{4, now.Add(-2 * time.Hour).UnixMilli(), profile, "previous binding"},
		{5, now.UnixMilli(), "changed", "old profile"},
		{6, now.Add(time.Hour).UnixMilli(), profile, "clock skew"},
		{7, now.UnixMilli(), profile, "valid"},
	}
	save := func(entries []journalEntry) error { return saveJournal(ctx, db, "test", "stream", entries) }
	if save(append(page, journalEntry{9, now.UnixMilli(), profile, "non-contiguous"})) == nil {
		t.Fatal("accepted broken page")
	}
	for range 2 {
		if err := save(page); err != nil {
			t.Fatal(err)
		}
	}
	var count, devices, gaps int
	var message string
	err = db.QueryRow(ctx, `SELECT count(*),min(message),(SELECT count(*) FROM bench_journal),(SELECT count(*) FROM bench_journal WHERE message LIKE 'Journal gap%') FROM locomotive_event`).Scan(&count, &message, &devices, &gaps)
	if err != nil || count != 1 || message != "valid" || devices != 4 || gaps != 1 {
		t.Fatal(err, count, message, devices, gaps)
	}
}
