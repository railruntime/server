-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE IF NOT EXISTS rfid_checkpoint (
    id text PRIMARY KEY,
    reader text NOT NULL,
    location_id uuid REFERENCES location(id) ON DELETE SET NULL,
    registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Preserve closed intervals for late files and equipment deletion.
CREATE TABLE IF NOT EXISTS rfid_assignment (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tag text NOT NULL,
    equipment_id uuid NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS rfid_active_tag ON rfid_assignment(tag) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rfid_active_item ON rfid_assignment(equipment_id) WHERE ended_at IS NULL;
CREATE OR REPLACE FUNCTION close_rfid_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE rfid_assignment SET ended_at=clock_timestamp() WHERE equipment_id=OLD.id AND ended_at IS NULL;
    RETURN OLD;
END $$;
CREATE OR REPLACE TRIGGER close_tag BEFORE DELETE ON equipment
FOR EACH ROW EXECUTE FUNCTION close_rfid_assignment();

CREATE TABLE IF NOT EXISTS rfid_passage (
    id uuid PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor text NOT NULL,
    payload jsonb NOT NULL,
    location_id uuid NOT NULL,
    place text NOT NULL,
    matches jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS rfid_recent ON rfid_passage(received_at DESC,id);
