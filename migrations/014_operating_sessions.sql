CREATE TABLE IF NOT EXISTS operating_session (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL,
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    started_by text NOT NULL,
    start_minutes bigint NOT NULL,
    ended_at timestamptz,
    ended_by text,
    end_minutes bigint
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_session ON operating_session ((true)) WHERE ended_at IS NULL;

-- Events share this row lock until commit. Starting and ending take it exclusively.
CREATE TABLE IF NOT EXISTS operating_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
    active_id bigint REFERENCES operating_session(id)
);
INSERT INTO operating_state(singleton) VALUES(true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS operating_crew (
    session_id bigint REFERENCES operating_session(id),
    username text NOT NULL,
    PRIMARY KEY(session_id,username)
);
CREATE TABLE IF NOT EXISTS operating_equipment (
    session_id bigint REFERENCES operating_session(id),
    equipment_id uuid NOT NULL,
    label text NOT NULL,
    PRIMARY KEY(session_id,equipment_id)
);
ALTER TABLE movement ADD COLUMN IF NOT EXISTS session_id bigint REFERENCES operating_session(id);
ALTER TABLE freight_receipt
    ADD COLUMN IF NOT EXISTS session_id bigint REFERENCES operating_session(id),
    ADD COLUMN IF NOT EXISTS equipment_id uuid,
    ADD COLUMN IF NOT EXISTS recorded_by text,
    ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
CREATE INDEX IF NOT EXISTS session_movements ON movement(session_id,seq DESC) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_deliveries ON freight_receipt(session_id) WHERE session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION assign_operating_session() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    item text;
BEGIN
    SELECT active_id INTO NEW.session_id FROM operating_state FOR SHARE;
    IF NEW.session_id IS NULL THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME='movement' THEN
        item := NEW.label;
    ELSE
        item := NEW.car;
        NEW.confirmed_at := clock_timestamp();
    END IF;
    INSERT INTO operating_crew VALUES(NEW.session_id,NEW.recorded_by) ON CONFLICT DO NOTHING;
    INSERT INTO operating_equipment VALUES(NEW.session_id,NEW.equipment_id,item) ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER link_session BEFORE INSERT ON movement
FOR EACH ROW EXECUTE FUNCTION assign_operating_session();
CREATE OR REPLACE TRIGGER link_session BEFORE INSERT ON freight_receipt
FOR EACH ROW EXECUTE FUNCTION assign_operating_session();
