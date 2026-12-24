-- SPDX-License-Identifier: AGPL-3.0-only
-- A switch list is an operator's plan, never a reservation or a movement.
CREATE TABLE IF NOT EXISTS local_freight (
    economy_id text REFERENCES simulation(economy_id) ON DELETE CASCADE,
    consist_id uuid REFERENCES consist(id) ON DELETE CASCADE,
    revision bigint NOT NULL DEFAULT 0,
    tasks jsonb NOT NULL DEFAULT '[]',
    PRIMARY KEY (economy_id,consist_id)
);
