// SPDX-License-Identifier: AGPL-3.0-only
package throttle

type Calibration struct {
	Curve   []int `json:"curve"`
	Minimum int   `json:"minimum"`
	Forward int   `json:"forward"`
	Reverse int   `json:"reverse"`
}

func (c Calibration) Valid() bool {
	if len(c.Curve) != 4 || c.Minimum < 0 || c.Minimum > 25 || c.Forward < -20 || c.Forward > 20 || c.Reverse < -20 || c.Reverse > 20 {
		return false
	}
	last := 1
	for _, v := range c.Curve {
		if v < last || v > 100 {
			return false
		}
		last = v
	}
	return true
}

// Match the host decoder's four linear segments and direction gain in
// tenths of a percent. The layout integrator uses whole percentage points.
func (c *cab) speedGoal(demand int) int {
	k := c.calibration
	if demand == 0 || k == nil {
		return demand
	}
	index := (demand - 1) / 25
	lower := 0
	if index > 0 {
		lower = k.Curve[index-1]
	}
	gain := 100 + k.Forward
	if c.Reverse {
		gain = 100 + k.Reverse
	}
	offset := demand - index*25
	tenths := ((lower*(25-offset)+k.Curve[index]*offset)*gain + 125) / 250
	return min(c.Performance.Maximum, max(1, k.Minimum, (tenths+5)/10))
}
