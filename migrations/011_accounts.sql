CREATE TABLE IF NOT EXISTS local_account (
    username text PRIMARY KEY CHECK (username ~ '^[a-z][a-z0-9_-]{2,31}$' AND username <> 'admin'),
    role text NOT NULL CHECK (role IN ('operator','viewer')),
    disabled boolean NOT NULL DEFAULT false,
    salt bytea NOT NULL,
    verifier bytea NOT NULL,
    iterations integer NOT NULL CHECK (iterations > 0)
);
ALTER TABLE movement ADD COLUMN IF NOT EXISTS recorded_by text NOT NULL DEFAULT '';
