ALTER TABLE equipment
    ADD COLUMN IF NOT EXISTS out_of_service boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS inspection_days integer NOT NULL DEFAULT 0 CHECK (inspection_days BETWEEN 0 AND 3650),
    ADD COLUMN IF NOT EXISTS next_inspection date,
    ADD COLUMN IF NOT EXISTS service_revision bigint NOT NULL DEFAULT 0;

-- A snapshot survives deletion and renumbering, like the movement journal.
CREATE TABLE IF NOT EXISTS service_record (
    equipment_id uuid NOT NULL,
    revision bigint NOT NULL,
    label text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('Inspection','Repair','Service','Status')),
    performed date NOT NULL,
    notes varchar(2000) NOT NULL,
    recorded_by text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    out_of_service boolean NOT NULL,
    inspection_days integer NOT NULL,
    next_inspection date,
    PRIMARY KEY (equipment_id, revision)
);
