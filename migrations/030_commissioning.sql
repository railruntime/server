-- SPDX-License-Identifier: AGPL-3.0-only
-- Preserve snapshots after equipment deletion, like service_record.
CREATE TABLE IF NOT EXISTS simulated_commissioning (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    equipment_id uuid NOT NULL,
    report jsonb NOT NULL,
    fingerprint bytea NOT NULL,
    imported_by text NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (equipment_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS commissioning_history ON simulated_commissioning (equipment_id, id DESC);
