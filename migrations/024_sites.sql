-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE IF NOT EXISTS site (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name varchar(80) NOT NULL,
    revision bigint NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS site_name ON site(lower(name));
CREATE TABLE IF NOT EXISTS track_layout (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    site_id text NOT NULL REFERENCES site(id),
    name varchar(80) NOT NULL,
    origin_x integer NOT NULL DEFAULT 0,
    origin_y integer NOT NULL DEFAULT 0,
    revision bigint NOT NULL DEFAULT 1,
    physical_plan jsonb,
    plan_background bytea,
    plan_revision bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS layout_name ON track_layout(site_id,lower(name));
INSERT INTO site(id,name) VALUES ('home','Home') ON CONFLICT (id) DO NOTHING;
INSERT INTO track_layout(id,site_id,name,physical_plan,plan_background,plan_revision)
SELECT 'main','home','Main layout',physical_plan,plan_background,coalesce(plan_revision,0)
FROM (VALUES (1)) seed(n) LEFT JOIN railroad ON true ON CONFLICT (id) DO NOTHING;
UPDATE railroad SET physical_plan=NULL,plan_background=NULL,plan_revision=0
WHERE physical_plan IS NOT NULL OR plan_background IS NOT NULL;
ALTER TABLE location ADD COLUMN IF NOT EXISTS layout_id text NOT NULL DEFAULT 'main' REFERENCES track_layout(id);
ALTER TABLE location DROP CONSTRAINT IF EXISTS location_railroad_id_x_y_key;
CREATE UNIQUE INDEX IF NOT EXISTS layout_position ON location(layout_id,x,y);
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON site
FOR EACH ROW EXECUTE FUNCTION record_activity('Layout');
CREATE OR REPLACE TRIGGER log_change AFTER INSERT OR UPDATE OR DELETE ON track_layout
FOR EACH ROW EXECUTE FUNCTION record_activity('Layout');
