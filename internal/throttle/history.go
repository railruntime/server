// SPDX-License-Identifier: AGPL-3.0-only
package throttle

import (
	"fmt"
	"strings"
)

type Recorder func(ids []string, actor, message string)

var descriptions = map[string]string{
	"take": "Control taken", "release": "Control released", "request": "Control requested",
	"cancel": "Request cancelled", "decline": "Request declined",
	"emergency": "Emergency stop applied", "stop": "Stop requested", "reset": "Emergency stop reset",
	"disconnect": "Link disconnected", "connect": "Link restored", "forward": "Direction forward", "reverse": "Direction reverse",
	"configure": "Settings saved",
}

// Called under the simulator lock. Never wait for storage here.
func (c *cab) event(actor, action string) {
	if c.record == nil || action == "heartbeat" || action == "wait" {
		return
	}
	message := descriptions[action]
	ids := routeUnits(c.id, c)
	switch action {
	case "approve":
		message = "Control transferred to " + c.Owner
	case "speed":
		message = fmt.Sprintf("Target %d%%", c.Target)
	case "expired":
		message = "Control expired"
	case "boundary":
		message = "Stopped at route boundary"
	case "invalidated":
		message = "Control ended after consist change"
	}
	if message == "" {
		for i, key := range actions {
			if action == key {
				state := "off"
				if c.Active[i] {
					state = "on"
				}
				message = c.Profile[i].Label + " " + state
				ids = ids[:1] // Consist functions address the lead locomotive.
				break
			}
		}
	}
	if message == "" {
		return
	}
	if strings.HasPrefix(c.id, "consist:") {
		if len(c.Units) == 0 {
			return
		}
		message = "Consist · " + message
	}
	c.record(ids, actor, message)
}
