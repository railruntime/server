package layout

import (
	"strings"
	"unicode"
)

// Signals are advisory. Links are explicit because a block may have several exits.
type Signal struct {
	Name       string `json:"name"`
	At         Point  `json:"at"`
	Block      string `json:"block"`
	Next       string `json:"next,omitempty"`
	Turnout    string `json:"turnout,omitempty"`
	Position   string `json:"position,omitempty"`
	Route      string `json:"route,omitempty"`
	NextSignal string `json:"nextSignal,omitempty"`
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
	protected := map[string]string{}
	for _, s := range d.Signals {
		protected[s.Name] = s.Block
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
		if s.NextSignal != "" && (s.Next == "" || protected[s.NextSignal] != s.Next) {
			return Invalid("Choose a signal protecting the following block for " + s.Name + ".")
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

// Validate against checked route entries and derived turnout settings.
func (d Drawing) validateSignalRoutes(settings map[string]map[string]string) error {
	routes := map[string]map[string]bool{}
	for _, r := range d.Routes {
		blocks := map[string]bool{}
		for _, port := range r.Entries {
			blocks[d.Segments[port/2].Block] = true
		}
		routes[r.Name] = blocks
	}
	for _, s := range d.Signals {
		if s.Route == "" {
			continue
		}
		if !routes[s.Route][s.Block] {
			return Invalid("Choose a route through the protected block for " + s.Name + ".")
		}
		if pos := settings[s.Route][s.Turnout]; pos != "" && pos != s.Position {
			return Invalid("The turnout position conflicts with the route for " + s.Name + ".")
		}
	}
	return nil
}

type SignalReading struct {
	Aspect string `json:"aspect"`
	Reason string `json:"reason"`
}

func (d Detection) stopReason(s Signal, states map[string]string) string {
	if states[s.Block] != "clear" {
		return s.Block + " is " + states[s.Block] + "."
	}
	if s.Turnout != "" {
		if d.Feedback[s.Turnout].Moving {
			return s.Turnout + " is moving."
		}
		if pos := d.Positions[s.Turnout]; pos == "" || pos == "unknown" {
			return s.Turnout + " has no position feedback."
		} else if pos != s.Position {
			return s.Turnout + " reports " + pos + ". Expected " + s.Position + "."
		}
	}
	if s.Route != "" {
		route := d.Interlocking[s.Route]
		if !route.Locked {
			return s.Route + " is not locked."
		}
		if route.Reason != "" {
			return route.Reason
		}
		if route.Progress != nil && route.Progress.Fault != "" {
			return route.Progress.Fault
		}
	}
	return ""
}

func (d Detection) signalReadings(signals []Signal) map[string]SignalReading {
	out := make(map[string]SignalReading, len(signals))
	if len(signals) == 0 {
		return out
	}
	states := map[string]string{}
	for _, b := range d.Blocks {
		states[b.Name] = b.State
	}
	// Determine all Stop aspects first. Look ahead just one signal, so even
	// circular lines have a stable result independent of evaluation order.
	for _, s := range signals {
		if reason := d.stopReason(s, states); reason != "" {
			out[s.Name] = SignalReading{"Stop", reason}
		} else {
			reason := s.Block + " clear."
			if s.Route != "" {
				reason += " " + s.Route + " locked."
			}
			out[s.Name] = SignalReading{"Clear", reason}
		}
	}
	for _, s := range signals {
		if out[s.Name].Aspect == "Stop" || s.Next == "" {
			continue
		}
		if states[s.Next] != "clear" {
			out[s.Name] = SignalReading{"Approach", s.Next + " is " + states[s.Next] + "."}
		} else if s.NextSignal != "" {
			if next, ok := out[s.NextSignal]; !ok || next.Aspect == "Stop" {
				out[s.Name] = SignalReading{"Approach", s.NextSignal + " at Stop."}
			}
		}
	}
	return out
}
