package migrations

import _ "embed"

//go:embed 001_roster.sql
var Initial string

//go:embed 002_details.sql
var details string

//go:embed 003_photo.sql
var photo string

var Roster = Initial + details + photo
