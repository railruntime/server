-- SPDX-License-Identifier: AGPL-3.0-only
-- Only wiring is durable. Sessions, detector readings and commands are volatile.
ALTER TABLE track_layout
    ADD COLUMN IF NOT EXISTS hub_config jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS hub_revision bigint NOT NULL DEFAULT 0;
