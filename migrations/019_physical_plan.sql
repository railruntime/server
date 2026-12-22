ALTER TABLE railroad
 ADD COLUMN IF NOT EXISTS physical_plan jsonb,
 ADD COLUMN IF NOT EXISTS plan_background bytea,
 ADD COLUMN IF NOT EXISTS plan_revision bigint NOT NULL DEFAULT 0;

-- Operational locations do not require a diagram coordinate.
ALTER TABLE location ALTER COLUMN x DROP NOT NULL, ALTER COLUMN y DROP NOT NULL;
