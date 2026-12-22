// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"encoding/json"
	"errors"
	"strconv"
	"strings"
)

type Device struct {
	Name    string
	Port    int
	Monitor *Monitor
}
type Fleet []Device

// Keep the single-bench environment as a shorthand for one device.
func Configure(list, key, port string) (Fleet, error) {
	type config struct {
		Name string `json:"name"`
		Port int    `json:"port"`
		Key  string `json:"key"`
	}
	var entries []config
	if list != "" {
		if key != "" || port != "" {
			return nil, errors.New("set either RAILRUNTIME_BENCHES or the single bench variables")
		}
		if json.Unmarshal([]byte(list), &entries) != nil || entries == nil {
			return nil, errors.New("RAILRUNTIME_BENCHES must be a JSON array of name, port and key objects")
		}
	} else if key != "" {
		if port == "" {
			port = "8765"
		}
		n, _ := strconv.Atoi(port)
		entries = []config{{"Simulator bench", n, key}}
	}
	names, ports, ids := map[string]bool{}, map[int]bool{}, map[string]bool{}
	var devices Fleet
	for _, entry := range entries {
		name := strings.TrimSpace(entry.Name)
		m, err := New(entry.Key, strconv.Itoa(entry.Port))
		if err != nil {
			return nil, err
		}
		if name == "" || m == nil {
			return nil, errors.New("each bench requires a name and key")
		}
		lower := strings.ToLower(name)
		if names[lower] || ports[entry.Port] || ids[m.device] {
			return nil, errors.New("bench names, ports and keys must be unique")
		}
		names[lower], ports[entry.Port], ids[m.device] = true, true, true
		devices = append(devices, Device{name, entry.Port, m})
	}
	return devices, nil
}

func (f Fleet) IDs() []string {
	ids := make([]string, len(f))
	for i, d := range f {
		ids[i] = d.Monitor.device
	}
	return ids
}
