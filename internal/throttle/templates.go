// SPDX-License-Identifier: AGPL-3.0-only
package throttle

// Built-ins have stable names and no database identity. Each call returns
// independent slots so editing one draft cannot alter another locomotive.
type Template struct {
	ID       string  `json:"id,omitempty"`
	Revision int     `json:"revision,omitempty"`
	Name     string  `json:"name"`
	Profile  Profile `json:"profile"`
}

func Presets() []Template {
	steam, diesel, passenger := DefaultProfile(), DefaultProfile(), DefaultProfile()
	for _, p := range []Profile{steam, diesel, passenger} {
		p[0].Behavior = "forward"
		p[3].Brightness = 50
		p[6] = Function{Label: "Rear light", Enabled: true, Behavior: "reverse"}
	}
	steam[4].Enabled = true
	steam[5] = Function{Label: "Chuff", Enabled: true}
	steam[7] = Function{Label: "Blowdown", Enabled: true, Pulse: true, PulseMs: 1500}
	for _, p := range []Profile{diesel, passenger} {
		p[2].Label = "Horn"
		p[5].Enabled = true
	}
	diesel[4] = Function{Label: "Ditch lights", Enabled: true, Behavior: "alternate", Partner: 8, IntervalMs: 500}
	passenger[4] = Function{Label: "Coach lights", Enabled: true, Brightness: 75}
	passenger[7] = Function{Label: "Door chime", Enabled: true, Pulse: true, PulseMs: 800}
	return []Template{
		{Name: "Default", Profile: DefaultProfile()},
		{Name: "Steam", Profile: steam},
		{Name: "Diesel", Profile: diesel},
		{Name: "Passenger", Profile: passenger},
	}
}

// A driving template with slots is a combined locomotive preset.
type DrivingTemplate struct {
	ID          string      `json:"id,omitempty"`
	Revision    int         `json:"revision,omitempty"`
	Name        string      `json:"name"`
	Performance Performance `json:"performance"`
	Profile     Profile     `json:"profile,omitempty"`
}

func LocomotivePresets() []DrivingTemplate {
	var out []DrivingTemplate
	for _, drive := range PerformancePresets() {
		name := drive.Name
		if drive.ID == "switcher" || drive.ID == "diesel" {
			name = "Diesel"
		}
		for _, f := range Presets() {
			if f.Name == name {
				out = append(out, DrivingTemplate{ID: "preset:" + drive.ID, Name: drive.Name, Performance: drive.Performance, Profile: f.Profile})
				break
			}
		}
	}
	return out
}
