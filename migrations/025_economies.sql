-- SPDX-License-Identifier: AGPL-3.0-only
-- Keep the original clock, inventory balances, handling deadlines and receipts.
ALTER TABLE simulation
    ADD COLUMN IF NOT EXISTS economy_id text NOT NULL DEFAULT 'main',
    ADD COLUMN IF NOT EXISTS name_revision bigint NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS name varchar(80) NOT NULL DEFAULT 'Main economy';
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_attribute WHERE attrelid='simulation'::regclass
               AND attname='singleton' AND NOT attisdropped) THEN
        ALTER TABLE simulation DROP COLUMN singleton;
        ALTER TABLE simulation ADD PRIMARY KEY(economy_id);
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS economy_name ON simulation(lower(name));

ALTER TABLE track_layout ADD COLUMN IF NOT EXISTS economy_id text DEFAULT 'main' REFERENCES simulation(economy_id);
ALTER TABLE track_layout ALTER COLUMN economy_id DROP DEFAULT;
ALTER TABLE freight ADD COLUMN IF NOT EXISTS economy_id text NOT NULL DEFAULT 'main' REFERENCES simulation(economy_id);
ALTER TABLE freight_receipt ADD COLUMN IF NOT EXISTS economy_id text NOT NULL DEFAULT 'main' REFERENCES simulation(economy_id);
CREATE INDEX IF NOT EXISTS economy_orders ON freight(economy_id,id);
CREATE INDEX IF NOT EXISTS economy_receipts ON freight_receipt(economy_id,delivered_at DESC,id DESC);

CREATE OR REPLACE VIEW industry_economy AS
SELECT i.id AS industry_id,l.layout_id,t.economy_id
FROM industry i JOIN location l ON l.id=i.location_id
JOIN track_layout t ON t.id=l.layout_id;
