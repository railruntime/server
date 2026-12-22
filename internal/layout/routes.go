package layout

import (
	"strings"
	"unicode"
)

// Entries are directed segment entry ports, including the first and last tracks.
type Route struct {
	ReleaseMode     string `json:"releaseMode,omitempty"`
	Group           string `json:"group,omitempty"`
	AllowUnassigned bool   `json:"allowUnassigned,omitempty"`
	Name            string `json:"name"`
	Entries         []int  `json:"entries"`
}

// Derive the required positions from the physical path, independent of defaults.
func (d Drawing) routeSettings(graph topology) (map[string]map[string]string, error) {
	result := map[string]map[string]string{}
	if len(d.Routes) > 256 {
		return nil, Invalid("Use at most 256 named routes.")
	}
	names := map[string]bool{}
	switches := map[int]Turnout{}
	for _, t := range d.Turnouts {
		switches[t.Common] = t
		switches[t.Through] = t
		switches[t.Branch] = t
	}
	for _, r := range d.Routes {
		key := strings.ToLower(r.Name)
		if key == "" || names[key] || !valid(r.Name, 48) || strings.TrimSpace(r.Name) != r.Name || strings.IndexFunc(r.Name, unicode.IsControl) >= 0 {
			return nil, Invalid("Use unique route names up to 48 characters.")
		}
		if !valid(r.Group, 48) || strings.TrimSpace(r.Group) != r.Group || strings.IndexFunc(r.Group, unicode.IsControl) >= 0 {
			return nil, Invalid("Use a conflict group up to 48 characters without surrounding spaces.")
		}
		names[key] = true
		settings := map[string]string{}
		visited := map[int]bool{}
		for i, entry := range r.Entries {
			if entry < 0 || entry >= 2*len(d.Segments) || visited[entry/2] {
				return nil, Invalid("Check missing or repeated track in route " + r.Name + ".")
			}
			visited[entry/2] = true
			if i == 0 {
				continue
			}
			exit := r.Entries[i-1] ^ 1
			if t, ok := switches[exit]; ok {
				common, leg := exit, entry
				if leg == t.Common {
					common, leg = leg, common
				}
				if common != t.Common || (leg != t.Through && leg != t.Branch) || settings[t.Name] != "" {
					return nil, Invalid("Check turnout " + t.Name + " in route " + r.Name + ".")
				}
				settings[t.Name] = "normal"
				if leg == t.Branch {
					settings[t.Name] = "reverse"
				}
			} else if next, ok := graph.next[exit]; !ok || next != entry {
				return nil, Invalid("Disconnected track in route " + r.Name + ".")
			}
		}
		if len(settings) == 0 {
			return nil, Invalid("Route " + r.Name + " must pass through a turnout.")
		}
		if _, err := r.sequence(d.Segments); err != nil {
			return nil, err
		}
		result[r.Name] = settings
	}
	return result, nil
}
