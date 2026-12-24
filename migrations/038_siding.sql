-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE location
    ADD COLUMN IF NOT EXISTS car_limit integer NOT NULL DEFAULT 0 CHECK (car_limit BETWEEN 0 AND 9999),
    ADD COLUMN IF NOT EXISTS load_spots text[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS unload_spots text[] NOT NULL DEFAULT '{}';

ALTER TABLE freight
    ADD COLUMN IF NOT EXISTS spot_location uuid REFERENCES location(id),
    ADD COLUMN IF NOT EXISTS spot text NOT NULL DEFAULT '';

-- Loading and unloading can share a physical spot.
CREATE UNIQUE INDEX IF NOT EXISTS freight_active_spot ON freight(spot_location,spot)
    WHERE spot_location IS NOT NULL;
