CREATE TABLE IF NOT EXISTS consist (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    railroad_id uuid NOT NULL REFERENCES railroad(id),
    name varchar(80) NOT NULL CHECK (length(name)>0),
    revision bigint NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS consist_name ON consist(railroad_id,lower(name));

CREATE TABLE IF NOT EXISTS consist_member (
    consist_id uuid NOT NULL REFERENCES consist(id) ON DELETE CASCADE,
    equipment_id uuid PRIMARY KEY REFERENCES equipment(id),
    ordinal integer NOT NULL CHECK (ordinal>0),
    UNIQUE(consist_id,ordinal)
);

ALTER TABLE movement
    ADD COLUMN IF NOT EXISTS consist_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS batch_id uuid;
