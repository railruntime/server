package layout

import (
	"strings"
	"unicode"
)

// Signal describes a visual simulation rule, independent of track connectivity.
type Signal struct {
	Name     string `json:"name"`
	At       Point  `json:"at"`
	Block    string `json:"block"`
	Next     string `json:"next,omitempty"`
	Turnout  string `json:"turnout,omitempty"`
	Position string `json:"position,omitempty"`
}

func (d Drawing) validateSignals() error {
	if len(d.Signals) > 5000 {
		return Invalid("Use at most 5,000 signals.")
	}
	blocks, switches, names := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, s := range d.Segments {
		if s.Block != "" {
			blocks[s.Block] = true
		}
	}
	for _, t := range d.Turnouts {
		switches[t.Name] = true
	}
	for _, s := range d.Signals {
		key := strings.ToLower(s.Name)
		if key == "" || names[key] || !valid(s.Name, 48) || strings.TrimSpace(s.Name) != s.Name || strings.IndexFunc(s.Name, unicode.IsControl) >= 0 {
			return Invalid("Use unique signal names of up to 48 characters.")
		}
		names[key] = true
		if s.At.X < 0 || s.At.Y < 0 || s.At.X > d.Width || s.At.Y > d.Height {
			return Invalid("Place signals inside the plan.")
		}
		if !blocks[s.Block] || s.Next != "" && (!blocks[s.Next] || s.Next == s.Block) {
			return Invalid("Check protected and following blocks for signal " + s.Name + ".")
		}
		if s.Turnout == "" {
			if s.Position != "" {
				return Invalid("Choose a turnout before setting a signal position requirement.")
			}
		} else if !switches[s.Turnout] || (s.Position != "normal" && s.Position != "reverse") {
			return Invalid("Check the turnout and required position for signal " + s.Name + ".")
		}
	}
	return nil
}
