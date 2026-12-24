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
	HandheldRevoked bool    `json:"handheldRevoked,omitempty"`
	DecoderID       string  `json:"decoderId,omitempty"`
	GatewayID       string  `json:"gatewayId,omitempty"`
	HandheldID      string  `json:"handheldId,omitempty"`
	Recovery        bool    `json:"recovery,omitempty"`
	PeerControl     bool    `json:"peerControl,omitempty"`
	Requester       string  `json:"requester,omitempty"`
	Reserved        string  `json:"reserved,omitempty"`
	MotionProfile   bool    `json:"motionProfile,omitempty"`
	Speed           *int    `json:"speed,omitempty"`
	OutputEffects   bool    `json:"outputEffects,omitempty"`
	OutputMapping   bool    `json:"outputMapping,omitempty"`
	ProfileID       *string `json:"profileId,omitempty"`
	Revision        uint64  `json:"revision"`
	Owner           string  `json:"owner"`
	Actor           string  `json:"actor,omitempty"`
	Offered         string  `json:"offered"`
	State           string  `json:"state"`
	Demand          int     `json:"demand"`
}
type Request struct {
	Slot        *int   `json:"slot,omitempty"`
	On          *bool  `json:"on,omitempty"`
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
	if c.HandheldRevoked && (req.Action == "handoff" || (req.Action == "approve" && c.Requester == "handheld")) {
		return "", errors.New("Handheld access revoked on this simulator")
	}
	if c.Recovery && req.Action != "stop" {
		return "", errors.New("Web supervision interrupted. Stop the decoder and claim a fresh offer.")
	}
	switch req.Action {
	case "stop":
		return "stop", nil
	case "request":
		if c.PeerControl && actor != "" && c.Owner != "none" && c.Actor != actor && c.Requester == "" && c.State == "accepted" && !o.Trip {
			return "request", nil
		}
	case "cancel":
		if c.PeerControl && actor != "" && actor == c.Requester {
			return "cancel", nil
		}
	case "approve", "decline":
		if !c.PeerControl || actor == "" || actor != c.Actor || c.Owner != "web" || c.Requester == "" || c.State != "accepted" || o.Trip {
			break
		}
		if req.Action == "approve" && (c.Demand != 0 || c.Speed == nil || *c.Speed != 0) {
			return "", errors.New("Wait for zero demand and standstill before approving.")
		}
		return req.Action, nil
	case "claim":
		if c.Reserved != "" && c.Reserved != actor {
			break
		}
		if c.Offered == "web" && c.Owner == "none" && !o.Trip {
			return "claim", nil
		}
	case "drive", "keep", "handoff", "function":
		if actor == "" || c.Actor != actor || c.Owner != "web" || o.Trip || c.State != "accepted" {
			break
		}
		if req.Action == "function" {
			if req.Slot == nil || *req.Slot < 0 || *req.Slot > 7 || req.On == nil ||
				o.Sample == nil || o.Sample.Functions == nil {
				return "", errors.New("A valid function and fresh decoder report are required.")
			}
			value := "0"
			if *req.On {
				value = "1"
			}
			return "fn " + strconv.Itoa(*req.Slot) + " " + value, nil
		}
		if req.Action == "handoff" && c.Requester != "" {
			return "", errors.New("Approve or decline the pending request first.")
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
	return m.post(ctx, map[string]any{"actor": actor, "command": command, "revision": req.Revision,
		"instance": req.Instance})
}

func (m *Monitor) post(ctx context.Context, payload map[string]any) error {
	payload["expires"] = time.Now().Add(time.Second).UnixMilli()
	data, err := json.Marshal(payload)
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

// Labels identify a tab to operators. Only full server-derived IDs authorize actions.
func ControllerLabel(actor string) string {
	switch actor {
	case "", "none":
		return ""
	case "handheld":
		return "Handheld"
	default:
		return "Browser " + actor[:min(8, len(actor))]
	}
}
