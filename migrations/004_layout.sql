CREATE TABLE IF NOT EXISTS location (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    railroad_id uuid NOT NULL REFERENCES railroad(id),
    name varchar(80) NOT NULL CHECK (length(name)>0),
    kind varchar(40) NOT NULL,
    x integer NOT NULL CHECK (x BETWEEN 1 AND 100),
    y integer NOT NULL CHECK (y BETWEEN 1 AND 100),
    UNIQUE(railroad_id,x,y)
);
CREATE UNIQUE INDEX IF NOT EXISTS location_name ON location(railroad_id,lower(name));

CREATE TABLE IF NOT EXISTS track (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(80) NOT NULL,
    a uuid NOT NULL REFERENCES location(id),
    b uuid NOT NULL REFERENCES location(id),
    CHECK (a <> b)
);
CREATE UNIQUE INDEX IF NOT EXISTS track_pair ON track(least(a,b),greatest(a,b),lower(name));

ALTER TABLE equipment
    ADD COLUMN IF NOT EXISTS location_id uuid REFERENCES location(id),
    ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;

-- Names are snapshots. The journal survives equipment and location deletion.
CREATE TABLE IF NOT EXISTS movement (
    seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    equipment_id uuid NOT NULL,
    label text NOT NULL,
    origin text NOT NULL,
    destination text NOT NULL,
    source text NOT NULL DEFAULT 'manual',
    note varchar(500) NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS movement_equipment ON movement(equipment_id,seq DESC);
