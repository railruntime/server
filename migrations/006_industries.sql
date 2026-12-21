CREATE TABLE IF NOT EXISTS commodity (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    railroad_id uuid NOT NULL REFERENCES railroad(id),
    name varchar(80) NOT NULL CHECK (length(name)>0),
    revision bigint NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS commodity_name ON commodity(railroad_id, lower(name));

CREATE TABLE IF NOT EXISTS industry (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id uuid NOT NULL REFERENCES location(id),
    name varchar(80) NOT NULL CHECK (length(name)>0),
    revision bigint NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS industry_name ON industry(location_id, lower(name));

CREATE TABLE IF NOT EXISTS industry_flow (
    industry_id uuid NOT NULL REFERENCES industry(id) ON DELETE CASCADE,
    commodity_id uuid NOT NULL REFERENCES commodity(id),
    direction text NOT NULL CHECK (direction IN ('produces','consumes')),
    PRIMARY KEY(industry_id,commodity_id,direction)
);
CREATE INDEX IF NOT EXISTS flow_commodity ON industry_flow(commodity_id);
