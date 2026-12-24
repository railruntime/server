// SPDX-License-Identifier: AGPL-3.0-only
package httpapi

import (
	"os"
	"testing"

	"github.com/railruntime/server/internal/activity"
	"github.com/railruntime/server/internal/economy"
	"github.com/railruntime/server/internal/layout"
)

func TestManifestClaims(t *testing.T) {
	db, h := database(t)()
	defer db.Close()
	ctx := t.Context()
	demo, err := os.ReadFile("../../demo/railroad.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, string(demo)); err != nil {
		t.Fatal(err)
	}
	check(t, h, "operating-sessions", `{"action":"start","name":"Coal extra"}`, 200)
	check(t, h, "freight", `{"action":"generate"}`, 200)
	board := func() economy.Board { return parse[economy.Board](t, check(t, h, "freight", "", 200)) }
	b := board()
	if len(b.Orders) != 2 {
		t.Fatal(b.Orders)
	}
	cars := []string{b.Orders[0].CarID, b.Orders[1].CarID}
	train, err := (layout.Store{DB: db}).SaveConsist(ctx, "", layout.Consist{Name: "Local", Members: cars})
	if err != nil {
		t.Fatal(err)
	}
	batch := func(action string) economy.Dispatch {
		d := economy.Dispatch{Action: action, SessionID: b.SessionID, ConsistID: train.ID, ConsistRevision: train.Revision}
		for _, o := range board().Orders {
			d.Manifest = append(d.Manifest, economy.ManifestJob{ID: o.ID, ClaimID: o.ClaimID})
		}
		return d
	}
	send := func(name string, d economy.Dispatch) error {
		_, err := (economy.Store{DB: db}).Dispatch(activity.WithActor(ctx, name), d)
		return err
	}
	stale := batch("claimManifest")
	for _, edit := range []func(*economy.Dispatch){
		func(d *economy.Dispatch) { d.ConsistRevision++ },
		func(d *economy.Dispatch) { d.SessionID++ },
		func(d *economy.Dispatch) { d.Manifest = d.Manifest[:1] },
		func(d *economy.Dispatch) { d.Manifest[1] = d.Manifest[0] },
	} {
		d := batch("claimManifest")
		edit(&d)
		if send("sam", d) != economy.ClaimConflict || board().Orders[0].Owner != "" {
			t.Fatal("invalid manifest changed ownership")
		}
	}
	if err := send("casey", economy.Dispatch{Action: "claim", SessionID: b.SessionID, ID: b.Orders[1].ID}); err != nil {
		t.Fatal(err)
	}
	for _, d := range []economy.Dispatch{stale, batch("claimManifest")} {
		if send("sam", d) != economy.ClaimConflict || board().Orders[0].Owner != "" {
			t.Fatal("partial claim survived conflict on second car")
		}
	}
	if err := send("casey", batch("claimManifest")); err != nil {
		t.Fatal(err)
	}
	release := batch("releaseManifest")
	if send("admin", release) != economy.ClaimConflict {
		t.Fatal("another actor released a manifest")
	}
	if err := send("casey", release); err != nil {
		t.Fatal(err)
	}
	results := make(chan error, 2)
	for _, name := range []string{"sam", "casey"} {
		go func() { results <- send(name, stale) }()
	}
	a, c := <-results, <-results
	orders := board().Orders
	if (a == nil) == (c == nil) || orders[0].Owner == "" || orders[0].Owner != orders[1].Owner {
		t.Fatal(a, c, orders)
	}
	if send(orders[0].Owner, release) != economy.ClaimConflict {
		t.Fatal("stale release")
	}
}
