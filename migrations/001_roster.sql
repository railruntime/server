CREATE TABLE IF NOT EXISTS railroad (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    singleton boolean NOT NULL UNIQUE DEFAULT true CHECK (singleton)
);

CREATE TABLE IF NOT EXISTS equipment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    railroad_id uuid NOT NULL REFERENCES railroad(id),
    kind text NOT NULL CHECK (length(kind) BETWEEN 1 AND 48),
    road_number text NOT NULL CHECK (length(road_number) BETWEEN 1 AND 32),
    created_at timestamptz NOT NULL DEFAULT now()
);
