-- SPDX-License-Identifier: AGPL-3.0-only
-- NULL for operator-imported files and the independent virtual reader.
ALTER TABLE rfid_passage ADD COLUMN IF NOT EXISTS simulated_route text;
CREATE INDEX IF NOT EXISTS rfid_assignment_history
    ON rfid_assignment(equipment_id, assigned_at);
