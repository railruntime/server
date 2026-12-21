package migrations

import _ "embed"

//go:embed 001_roster.sql
var Initial string

//go:embed 002_details.sql
var details string

var Roster = Initial + details
