-- SPDX-License-Identifier: AGPL-3.0-only
-- One observation per enabled recipe minute, regardless of its number of flows.
CREATE TABLE IF NOT EXISTS industry_runtime (
 economy_id text NOT NULL REFERENCES simulation(economy_id) ON DELETE CASCADE,
 industry_id uuid NOT NULL REFERENCES industry(id) ON DELETE CASCADE,
 enabled_minutes bigint NOT NULL CHECK (enabled_minutes > 0),
 productive_minutes bigint NOT NULL CHECK (productive_minutes BETWEEN 0 AND enabled_minutes),
 PRIMARY KEY (economy_id, industry_id)
);
