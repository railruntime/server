// SPDX-License-Identifier: AGPL-3.0-only
package layout

import (
	"crypto/rand"
	"fmt"
	"slices"
)

// Old plans (including the demo) have no IDs. Scope temporary IDs to a single
// immutable layout revision until the next save writes them into the drawing.
func (d Drawing) legacyIDs(revision int64) {
	sections := map[sectionKey]string{}
	for i := range d.Segments {
		s := &d.Segments[i]
		if s.ID == "" {
			s.ID = fmt.Sprintf("track-%d-%d", revision, i)
		}
		if s.Section != "" && s.SectionID == "" {
			k := sectionKey{s.Block, s.Section}
			if sections[k] == "" {
				sections[k] = fmt.Sprintf("section-%d-%d", revision, i)
			}
			s.SectionID = sections[k]
		}
	}
	for i := range d.Turnouts {
		if d.Turnouts[i].ID == "" {
			d.Turnouts[i].ID = fmt.Sprintf("turnout-%d-%d", revision, i)
		}
	}
}

// Reuse only identifiers present on the previous saved drawing. In particular,
// undoing a deletion after saving cannot revive an obsolete assignment.
func (d Drawing) assignIDs(old Drawing) error {
	tracks, points, sections := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, s := range old.Segments {
		tracks[s.ID] = true
		if s.Section != "" {
			sections[s.SectionID] = true
		}
	}
	for _, t := range old.Turnouts {
		points[t.ID] = true
	}
	seen := map[string]bool{}
	for i := range d.Turnouts {
		t := &d.Turnouts[i]
		if !points[t.ID] {
			t.ID = rand.Text()
		}
		if seen[t.ID] {
			return Invalid("Duplicate turnout identity.")
		}
		seen[t.ID] = true
	}
	ids := map[sectionKey]string{}
	for i := range d.Segments {
		s := &d.Segments[i]
		if !tracks[s.ID] {
			s.ID = rand.Text()
		}
		if seen[s.ID] {
			return Invalid("Duplicate track identity.")
		}
		seen[s.ID] = true
		if s.Section == "" || !sections[s.SectionID] {
			s.SectionID = ""
			continue
		}
		k := sectionKey{s.Block, s.Section}
		if ids[k] == s.SectionID {
			continue
		}
		if seen[s.SectionID] || ids[k] != "" {
			return Invalid("Each detector must identify exactly one section.")
		}
		ids[k] = s.SectionID
		seen[s.SectionID] = true
	}
	for i := range d.Segments {
		s := &d.Segments[i]
		if s.Section == "" {
			continue
		}
		k := sectionKey{s.Block, s.Section}
		if ids[k] == "" {
			ids[k] = rand.Text()
		}
		s.SectionID = ids[k]
	}
	return nil
}

type equipmentRef struct {
	Target  HubTarget `json:"target"`
	ID      string    `json:"id"`
	Members []string  `json:"members"`
}

func (d Drawing) equipment() map[HubTarget]equipmentRef {
	out := map[HubTarget]equipmentRef{}
	for _, s := range d.Segments {
		if s.Section == "" {
			continue
		}
		k := HubTarget{Block: s.Block, Section: s.Section}
		ref := out[k]
		ref.ID = s.SectionID
		ref.Target = k
		ref.Members = append(ref.Members, s.ID)
		out[k] = ref
	}
	for _, ref := range out {
		slices.Sort(ref.Members)
	}
	for _, t := range d.Turnouts {
		k := HubTarget{Turnout: t.Name}
		ref := equipmentRef{ID: t.ID, Target: k}
		for _, p := range []int{t.Common, t.Through, t.Branch} {
			ref.Members = append(ref.Members, fmt.Sprintf("%s/%d", d.Segments[p/2].ID, p%2))
		}
		out[k] = ref
	}
	return out
}
