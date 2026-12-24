-- SPDX-License-Identifier: AGPL-3.0-only
-- Index the identity frozen on import, never today's owner of a tag.
DO $$
BEGIN
    IF to_regclass('rfid_sighting') IS NULL THEN
        CREATE TABLE rfid_sighting (
            equipment_id uuid NOT NULL,
            passage_id uuid NOT NULL REFERENCES rfid_passage(id) ON DELETE CASCADE,
            tag text NOT NULL,
            observed_at timestamptz NOT NULL,
            received_at timestamptz NOT NULL,
            PRIMARY KEY (equipment_id, passage_id)
        );
        INSERT INTO rfid_sighting
        SELECT (m.value->>'equipmentId')::uuid,p.id,m.key,(p.payload->>'observedAt')::timestamptz,p.received_at
        FROM rfid_passage p CROSS JOIN LATERAL jsonb_each(p.matches) m;
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS rfid_sighting_history
    ON rfid_sighting(equipment_id, observed_at DESC, received_at DESC, passage_id DESC);

CREATE OR REPLACE FUNCTION index_rfid_passage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO rfid_sighting
    SELECT (m.value->>'equipmentId')::uuid,NEW.id,m.key,(NEW.payload->>'observedAt')::timestamptz,NEW.received_at
    FROM jsonb_each(NEW.matches) m;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER index_rfid_matches AFTER INSERT ON rfid_passage
FOR EACH ROW EXECUTE FUNCTION index_rfid_passage();

-- Both the roster and the movement transaction use the same freshness rules.
CREATE OR REPLACE VIEW rfid_latest AS
SELECT e.id AS equipment_id,e.revision,e.location_id AS recorded_id,
       s.passage_id,s.observed_at,p.location_id,p.place,p.payload->>'checkpoint' AS checkpoint,
       EXISTS (SELECT FROM movement m WHERE m.equipment_id=e.id AND m.recorded_at>=s.observed_at) AS superseded,
       EXISTS (SELECT FROM rfid_sighting other JOIN rfid_passage op ON op.id=other.passage_id
               WHERE other.equipment_id=e.id AND other.observed_at=s.observed_at
               AND op.location_id<>p.location_id) AS conflicting
FROM equipment e
JOIN LATERAL (
    SELECT * FROM rfid_sighting WHERE equipment_id=e.id
    ORDER BY observed_at DESC,received_at DESC,passage_id DESC LIMIT 1
) s ON true
JOIN rfid_passage p ON p.id=s.passage_id;
