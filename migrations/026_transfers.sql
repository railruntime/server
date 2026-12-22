-- SPDX-License-Identifier: AGPL-3.0-only
-- Each endpoint is an existing location. The two layouts stay independent.
CREATE TABLE IF NOT EXISTS transfer_link (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    economy_id text NOT NULL REFERENCES simulation(economy_id),
    name varchar(80) NOT NULL,
    origin uuid NOT NULL REFERENCES location(id),
    destination uuid NOT NULL REFERENCES location(id),
    minutes integer NOT NULL CHECK(minutes BETWEEN 1 AND 525600),
    capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 10000),
    cost numeric(12,2) NOT NULL CHECK(cost>=0),
    automatic boolean NOT NULL,
    revision bigint NOT NULL DEFAULT 1,
    CHECK(origin<>destination)
);
CREATE UNIQUE INDEX IF NOT EXISTS transfer_name ON transfer_link(economy_id,lower(name));
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON transfer_link
FOR EACH ROW EXECUTE FUNCTION record_activity('Freight');

-- Preserve the customer's existing reservation while neither car carries the load.
ALTER TABLE freight ALTER COLUMN car_id DROP NOT NULL;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='freight'::regclass
                   AND conname='freight_transload') THEN
        ALTER TABLE freight ADD CONSTRAINT freight_transload CHECK(car_id IS NOT NULL OR stage='loaded');
    END IF;
END $$;

-- Retain the manifest after delivery, link removal and equipment retirement.
CREATE TABLE IF NOT EXISTS transfer_trip (
    order_id bigint PRIMARY KEY,
    economy_id text NOT NULL REFERENCES simulation(economy_id),
    link_id uuid REFERENCES transfer_link(id) ON DELETE SET NULL,
    link_name text NOT NULL,
    origin text NOT NULL,
    destination text NOT NULL,
    cargo text NOT NULL,
    customer text NOT NULL,
    source_car text NOT NULL,
    receiving_car text,
    cost numeric(12,2) NOT NULL,
    automatic boolean NOT NULL,
    departed_at timestamp NOT NULL,
    due_minute bigint NOT NULL,
    arrived_at timestamp,
    collected_at timestamp,
    CHECK(collected_at IS NULL OR arrived_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS transfer_pending ON transfer_trip(link_id) WHERE collected_at IS NULL;
CREATE INDEX IF NOT EXISTS transfer_due ON transfer_trip(economy_id,due_minute) WHERE arrived_at IS NULL;
CREATE INDEX IF NOT EXISTS transfer_history ON transfer_trip(economy_id,collected_at DESC);
