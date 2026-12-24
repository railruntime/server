-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE IF NOT EXISTS bench_pairing (
    device text PRIMARY KEY,
    label text NOT NULL DEFAULT '',
    paired_at timestamptz NOT NULL DEFAULT now()
);
-- Keep previously approved assignments usable across the upgrade.
INSERT INTO bench_pairing(device) SELECT device FROM bench_binding
ON CONFLICT (device) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='bench_binding'::regclass
                   AND conname='bench_binding_pairing_fk') THEN
        ALTER TABLE bench_binding ADD CONSTRAINT bench_binding_pairing_fk
            FOREIGN KEY (device) REFERENCES bench_pairing(device);
    END IF;
END $$;
