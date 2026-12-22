-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE IF NOT EXISTS driving_template (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 48),
    revision integer NOT NULL DEFAULT 1,
    performance jsonb NOT NULL CHECK (jsonb_typeof(performance) = 'object'),
    profile jsonb CHECK (jsonb_typeof(profile) = 'array' AND jsonb_array_length(profile) = 8)
);
CREATE UNIQUE INDEX IF NOT EXISTS driving_template_name ON driving_template (lower(name));
