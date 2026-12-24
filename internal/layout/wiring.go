// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/railruntime/server/internal/activity"
)

type wiring []savedHub
type savedHub struct {
	ID       string         `json:"id"`
	Name     string         `json:"name"`
	Channels []savedChannel `json:"channels"`
}
type savedChannel struct {
	equipmentRef
	Number int    `json:"number"`
	Review string `json:"review,omitempty"`
}

const missingEquipment = "removed"

// Renames follow the ID. Changes in coverage or leg roles require an explicit
// new assignment. Review remains latched even if later edits undo the change.
func (w wiring) reconcile(d Drawing) {
	if len(w) == 0 {
		return
	}
	index := map[string]equipmentRef{}
	for _, ref := range d.equipment() {
		index[ref.ID] = ref
	}
	for _, h := range w {
		for i := range h.Channels {
			c := &h.Channels[i]
			ref, ok := index[c.ID]
			if !ok {
				c.Review = missingEquipment
				continue
			}
			c.Target = ref.Target
			if !slices.Equal(c.Members, ref.Members) {
				c.Review = "changed"
			}
		}
	}
}

func (sim *Detectors) restore(w wiring) {
	w.reconcile(sim.trainPlan)
	for _, saved := range w {
		h := &virtualHub{HubView: HubView{ID: saved.ID, Name: saved.Name, Status: "restored"}, channels: map[int]*hubChannel{}}
		sim.hubs[h.ID] = h
		for _, ch := range saved.Channels {
			c := &hubChannel{
				ChannelView: ChannelView{Number: ch.Number, Target: ch.Target, Review: ch.Review, TargetID: ch.ID},
				hub:         h, members: ch.Members,
			}
			h.channels[ch.Number] = c
			if ch.Review == missingEquipment {
				continue
			}
			sim.bindings[ch.Target] = c
			sim.resetTarget(ch.Target, false, time.Time{})
		}
	}
}

func (sim *Detectors) wiring() wiring {
	w := wiring{}
	for _, h := range sim.hubs {
		entry := savedHub{ID: h.ID, Name: h.Name, Channels: []savedChannel{}}
		for _, c := range h.channels {
			entry.Channels = append(entry.Channels, savedChannel{
				equipmentRef: equipmentRef{ID: c.TargetID, Target: c.Target, Members: c.members},
				Number:       c.Number, Review: c.Review,
			})
		}
		w = append(w, entry)
	}
	return w
}

type hubStorage struct {
	config  wiring
	version int64
	write   func(wiring) error
}

func (s Store) saveWiring(ctx context.Context, plan, version int64, w wiring) error {
	var next int64
	err := activity.Row(ctx, s.DB, `UPDATE track_layout SET hub_config=$1, hub_revision=hub_revision+1
        WHERE id=$2 AND plan_revision=$3 AND hub_revision=$4 RETURNING hub_revision`, w, s.LayoutID, plan, version).Scan(&next)
	if errors.Is(err, pgx.ErrNoRows) {
		return Conflict("Layout wiring changed. Reload before editing.")
	}
	return err
}
