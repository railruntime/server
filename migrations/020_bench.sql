-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE IF NOT EXISTS bench_binding (
    device text PRIMARY KEY,
    equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS bench_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device text NOT NULL,
    observed timestamptz NOT NULL DEFAULT now(),
    message text NOT NULL
);
CREATE INDEX IF NOT EXISTS bench_recent ON bench_event(device, id DESC);

-- Changing the roster kind must not silently reactivate an old binding later.
CREATE OR REPLACE FUNCTION remove_bench_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM bench_binding WHERE equipment_id = NEW.id;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER unbind_bench AFTER UPDATE OF kind ON equipment
FOR EACH ROW WHEN (NEW.kind <> 'Locomotive') EXECUTE FUNCTION remove_bench_binding();
