// SPDX-License-Identifier: AGPL-3.0-only

package migrations

import _ "embed"

//go:embed 001_roster.sql
var Initial string

//go:embed 002_details.sql
var details string

//go:embed 003_photo.sql
var photo string

//go:embed 004_layout.sql
var layout string

//go:embed 005_consists.sql
var consists string

//go:embed 006_industries.sql
var industries string

//go:embed 007_economy.sql
var economy string

//go:embed 008_freight.sql
var freight string

//go:embed 009_settings.sql
var settings string

//go:embed 010_track_display.sql
var trackDisplay string

//go:embed 011_accounts.sql
var accounts string

//go:embed 012_activity.sql
var activity string

//go:embed 013_maintenance.sql
var maintenance string

//go:embed 014_operating_sessions.sql
var sessions string

//go:embed 015_switching.sql
var switching string

//go:embed 016_throttle_profiles.sql
var profiles string

//go:embed 017_performance.sql
var performance string

//go:embed 018_consist_drive.sql
var drive string

//go:embed 019_physical_plan.sql
var plan string

//go:embed 020_bench.sql
var bench string

//go:embed 021_function_templates.sql
var templates string

//go:embed 022_driving_templates.sql
var drivingTemplates string

//go:embed 023_bench_pairing.sql
var pairing string

//go:embed 024_sites.sql
var sites string

//go:embed 025_economies.sql
var economies string

//go:embed 026_transfers.sql
var transfers string

//go:embed 027_accounting.sql
var accounting string

//go:embed 028_recipes.sql
var recipes string

//go:embed 029_speed_calibration.sql
var calibration string

//go:embed 030_commissioning.sql
var commissioning string

//go:embed 031_locomotive_history.sql
var locomotiveHistory string

//go:embed 032_bench_journal.sql
var journal string

//go:embed 033_rfid.sql
var rfid string

//go:embed 034_layout_passages.sql
var layoutPassages string

//go:embed 035_equipment_sightings.sql
var equipmentSightings string

//go:embed 036_layout_hubs.sql
var layoutHubs string

//go:embed 037_local_freight.sql
var localFreight string

//go:embed 038_siding.sql
var siding string

//go:embed 039_contracts.sql
var contracts string

//go:embed 040_railroad_finance.sql
var railroadFinance string

//go:embed 041_industry_runtime.sql
var industryRuntime string

var Roster = Initial + details + photo + layout + consists + industries + economy + freight + settings + trackDisplay + accounts + activity + maintenance + sessions + switching + profiles + performance + drive + plan + bench + templates + drivingTemplates + pairing + sites + economies + transfers + accounting + recipes + calibration + commissioning + locomotiveHistory + journal + rfid + layoutPassages + equipmentSightings + layoutHubs + localFreight + siding + contracts + railroadFinance + industryRuntime
