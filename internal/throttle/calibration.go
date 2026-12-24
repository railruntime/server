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
	tenths := c.calibration.TargetTenths(demand, c.Performance.Maximum, c.Reverse)
	if tenths == 0 {
		return 0
	}
	return max(1, (tenths+5)/10)
}

// TargetTenths takes a whole-percent demand and returns an unsigned magnitude.
func (k *Calibration) TargetTenths(demand, maximum int, reverse bool) int {
	if demand == 0 || k == nil {
		return demand * 10
	}
	index := (demand - 1) / 25
	lower := 0
	if index > 0 {
		lower = k.Curve[index-1]
	}
	gain := 100 + k.Forward
	if reverse {
		gain = 100 + k.Reverse
	}
	offset := demand - index*25
	tenths := ((lower*(25-offset)+k.Curve[index]*offset)*gain + 125) / 250
	return min(maximum*10, max(1, k.Minimum*10, tenths))
}
