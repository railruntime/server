-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS speed_calibration jsonb;
ALTER TABLE equipment ADD COLUMN IF NOT EXISTS calibration_revision bigint NOT NULL DEFAULT 1;
