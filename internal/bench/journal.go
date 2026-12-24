// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type journalEntry struct {
	Seq     int64
	At      int64
	Profile string
	Message string
}

// History retrieval has its own deadline. It never updates the live monitor or sends commands.
func (m *Monitor) reconcile(ctx context.Context, db *pgxpool.Pool) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			o := m.Status(time.Now()).Reading
			if o == nil || len(o.Journal) != 32 {
				continue
			}
			if _, err := hex.DecodeString(o.Journal); err != nil {
				continue
			}
			page, cancel := context.WithTimeout(ctx, 900*time.Millisecond)
			err := m.readJournal(page, db, o.Journal)
			cancel()
			if err != nil && ctx.Err() == nil {
				log.Printf("bench journal %s: %v", m.device, err)
			}
		}
	}
}

func (m *Monitor) readJournal(ctx context.Context, db *pgxpool.Pool, stream string) error {
	var after int64
	err := db.QueryRow(ctx, "SELECT last_seq FROM bench_cursor WHERE device=$1 AND stream=$2", m.device, stream).Scan(&after)
	if err != nil && err != pgx.ErrNoRows {
		return err
	}
	path := fmt.Sprintf("/journal/%s/%d", stream, after)
	req, err := http.NewRequestWithContext(ctx, "GET", strings.TrimSuffix(m.url, "/observation")+path, nil)
	if err != nil {
		return err
	}
	var nonce [16]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		return err
	}
	challenge := hex.EncodeToString(nonce[:])
	proof := func(prefix string, data []byte) []byte {
		mac := hmac.New(sha256.New, m.key)
		mac.Write([]byte(prefix + challenge + path))
		mac.Write(data)
		return mac.Sum(nil)
	}
	req.Header.Set("X-Rail-Challenge", challenge)
	req.Header.Set("X-Rail-Read", hex.EncodeToString(proof("read:", nil)))
	res, err := m.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil {
		return err
	}
	signature, err := hex.DecodeString(res.Header.Get("X-Rail-Proof"))
	if err != nil || res.StatusCode != 200 || len(data) > 65536 || !hmac.Equal(signature, proof("page:", data)) {
		return errors.New("unverified journal page")
	}
	var page struct {
		Stream string
		Events []journalEntry
	}
	if json.Unmarshal(data, &page) != nil || page.Stream != stream || len(page.Events) > 32 {
		return errors.New("invalid journal page")
	}
	if len(page.Events) == 0 {
		return nil
	}
	return saveJournal(ctx, db, m.device, stream, page.Events)
}

func saveJournal(ctx context.Context, db *pgxpool.Pool, device, stream string, events []journalEntry) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var last int64
	err = tx.QueryRow(ctx, `INSERT INTO bench_cursor(device,stream) VALUES($1,$2)
 ON CONFLICT(device,stream) DO UPDATE SET device=excluded.device RETURNING last_seq`, device, stream).Scan(&last)
	if err != nil {
		return err
	}
	var id, profile string
	var assigned time.Time
	var cfg Configuration
	err = tx.QueryRow(ctx, `SELECT e.id::text,b.assigned_at,e.throttle_profile,e.throttle_performance,e.speed_calibration
 FROM bench_binding b JOIN equipment e ON e.id=b.equipment_id WHERE b.device=$1 FOR SHARE OF b,e`, device).Scan(&id, &assigned, &cfg.Profile, &cfg.Performance, &cfg.Calibration)
	if err == nil && cfg.Normalize() {
		profile = cfg.ID(id)
	} else if err != nil && err != pgx.ErrNoRows {
		return err
	}
	now := time.Now()
	for i, e := range events {
		if e.Seq <= 0 || (i > 0 && e.Seq != events[i-1].Seq+1) || len(e.Message) > 640 || strings.ContainsRune(e.Message, 0) {
			return errors.New("invalid journal entry")
		}
		if e.Seq <= last {
			continue
		}
		at := time.UnixMilli(e.At)
		msg := "Journal · " + e.Message
		switch {
		case e.At <= 0 || at.After(now):
			at = now
			msg = "Journal · clock conflict · " + e.Message
		case profile == "" || profile != e.Profile || at.Before(assigned):
			msg = "Journal · unassigned or settings changed · " + e.Message
		default:
			if _, err = tx.Exec(ctx, `INSERT INTO locomotive_event(equipment_id,observed,source,message) VALUES($1,$2,'Journal',$3)`, id, at, e.Message); err != nil {
				return err
			}
		}
		if e.Seq > last+1 {
			msg = fmt.Sprintf("Journal gap · %d missing · %s", e.Seq-last-1, msg)
		}
		if _, err = tx.Exec(ctx, "INSERT INTO bench_journal(device,observed,message) VALUES($1,$2,$3)", device, at, msg); err != nil {
			return err
		}
		last = e.Seq
	}
	if _, err = tx.Exec(ctx, "UPDATE bench_cursor SET last_seq=$3 WHERE device=$1 AND stream=$2", device, stream, last); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM bench_journal WHERE id IN (SELECT id FROM bench_journal WHERE device=$1 ORDER BY id DESC OFFSET 100)`, device); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
