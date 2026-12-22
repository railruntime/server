// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Control is present only when a signed host simulation opts into web commands.
type Control struct {
	Revision uint64 `json:"revision"`
	Owner    string `json:"owner"`
	Actor    string `json:"actor,omitempty"`
	Offered  string `json:"offered"`
	State    string `json:"state"`
	Demand   int    `json:"demand"`
}
type Request struct {
	Device      string `json:"device"`
	EquipmentID string `json:"equipmentId"`
	Instance    string `json:"instance"`
	Revision    uint64 `json:"revision"`
	Action      string `json:"action"`
	Demand      *int   `json:"demand,omitempty"`
}

func authorize(o *Observation, actor string, req Request) (string, error) {
	if o == nil || !o.Ready || o.Control == nil || req.Instance != o.Instance || (req.Action != "stop" && req.Revision != o.Control.Revision) {
		return "", errors.New("Decoder state changed. Check the current owner and retry.")
	}
	c := o.Control
	switch req.Action {
	case "stop":
		return "stop", nil
	case "claim":
		if c.Offered == "web" && c.Owner == "none" && !o.Trip {
			return "claim", nil
		}
	case "drive", "keep", "handoff":
		if actor == "" || c.Actor != actor || c.Owner != "web" || o.Trip || c.State != "accepted" {
			break
		}
		if req.Action == "handoff" && c.Demand != 0 {
			return "", errors.New("Apply zero before handing off.")
		}
		if req.Action != "drive" {
			return req.Action, nil
		}
		if req.Demand == nil || *req.Demand < -1000 || *req.Demand > 1000 || (*req.Demand)*c.Demand < 0 {
			return "", errors.New("Use a valid demand and apply zero before reversing.")
		}
		return "drive " + strconv.Itoa(*req.Demand), nil
	}
	return "", errors.New("No confirmed authority for this command.")
}

// A successful POST only confirms forwarding. The next observation carries the radio outcome.
func (m *Monitor) Forward(ctx context.Context, actor string, req Request) error {
	command, err := authorize(m.Status(time.Now()).Reading, actor, req)
	if err != nil {
		return err
	}
	data, err := json.Marshal(map[string]any{"actor": actor, "command": command, "revision": req.Revision,
		"instance": req.Instance, "expires": time.Now().Add(time.Second).UnixMilli()})
	if err != nil {
		return err
	}
	url := strings.TrimSuffix(m.url, "/observation") + "/control"
	call, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(data))
	if err != nil {
		return err
	}
	mac := hmac.New(sha256.New, m.key)
	mac.Write([]byte("control-v1:"))
	mac.Write(data)
	call.Header.Set("Content-Type", "application/json")
	call.Header.Set("X-Rail-Proof", hex.EncodeToString(mac.Sum(nil)))
	res, err := m.client.Do(call)
	if err == nil {
		defer res.Body.Close()
		if res.StatusCode == 200 {
			return nil
		}
	}
	return errors.New("Command unconfirmed. Check the simulator before issuing another request.")
}
