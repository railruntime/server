-- SPDX-License-Identifier: AGPL-3.0-only
-- Preserve identity independently of the current assignment. Existing device
-- events cannot be attributed retrospectively.
ALTER TABLE bench_binding ADD COLUMN IF NOT EXISTS assigned_at timestamptz NOT NULL DEFAULT clock_timestamp();

CREATE TABLE IF NOT EXISTS locomotive_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    equipment_id uuid NOT NULL,
    observed timestamptz NOT NULL DEFAULT clock_timestamp(),
    source text NOT NULL,
    actor text NOT NULL DEFAULT '',
    message text NOT NULL
);
CREATE INDEX IF NOT EXISTS locomotive_recent ON locomotive_event(equipment_id, observed DESC, id DESC);

CREATE OR REPLACE FUNCTION record_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.equipment_id = NEW.equipment_id THEN
        RETURN NEW;
    END IF;
    IF TG_OP <> 'INSERT' THEN
        INSERT INTO locomotive_event(equipment_id, source, message)
        VALUES (OLD.equipment_id, 'Decoder', 'Simulator unbound');
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    INSERT INTO locomotive_event(equipment_id, observed, source, message)
    VALUES (NEW.equipment_id, NEW.assigned_at, 'Decoder', 'Simulator bound');
    RETURN NEW;
END;
$$;
-- AFTER avoids phantom inserts on INSERT ... ON CONFLICT DO UPDATE.
CREATE OR REPLACE FUNCTION stamp_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.equipment_id <> OLD.equipment_id THEN NEW.assigned_at := clock_timestamp(); END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER stamp_assignment BEFORE UPDATE ON bench_binding
FOR EACH ROW EXECUTE FUNCTION stamp_assignment();
CREATE OR REPLACE TRIGGER record_assignment AFTER INSERT OR UPDATE OR DELETE ON bench_binding
FOR EACH ROW EXECUTE FUNCTION record_assignment();

CREATE OR REPLACE FUNCTION capture_bench_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO locomotive_event(equipment_id, observed, source, message)
    SELECT equipment_id, NEW.observed, 'Decoder', NEW.message
    FROM bench_binding WHERE device=NEW.device AND assigned_at <= NEW.observed;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER capture_bench_event AFTER INSERT ON bench_event
FOR EACH ROW EXECUTE FUNCTION capture_bench_event();

CREATE OR REPLACE FUNCTION trim_locomotive_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM locomotive_event WHERE id IN (
        SELECT id FROM locomotive_event WHERE equipment_id=NEW.equipment_id
        ORDER BY observed DESC, id DESC OFFSET 500
    );
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trim_locomotive_events AFTER INSERT ON locomotive_event
FOR EACH ROW EXECUTE FUNCTION trim_locomotive_events();
