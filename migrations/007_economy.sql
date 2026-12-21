ALTER TABLE commodity ADD COLUMN IF NOT EXISTS unit varchar(24) NOT NULL DEFAULT 'units';

CREATE TABLE IF NOT EXISTS simulation (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    simulated_at timestamp NOT NULL DEFAULT date_trunc('minute',now() AT TIME ZONE 'UTC'),
    running boolean NOT NULL DEFAULT false,
    multiplier integer NOT NULL DEFAULT 1 CHECK (multiplier BETWEEN 1 AND 1440),
    offline boolean NOT NULL DEFAULT false,
    last_tick timestamptz NOT NULL DEFAULT now(),
    remainder_us bigint NOT NULL DEFAULT 0 CHECK (remainder_us BETWEEN 0 AND 59999999),
    revision bigint NOT NULL DEFAULT 1
);
INSERT INTO simulation(singleton) VALUES(true) ON CONFLICT DO NOTHING;

-- Quantity is stored in sixtieths so one-minute increments remain exact
-- even for hourly rates that cannot be divided evenly by sixty.
CREATE TABLE IF NOT EXISTS inventory (
    industry_id uuid NOT NULL,
    commodity_id uuid NOT NULL,
    direction text NOT NULL,
    enabled boolean NOT NULL,
    capacity numeric(15,3) NOT NULL CHECK (capacity>0),
    quantity60 numeric(17,3) NOT NULL CHECK (quantity60 BETWEEN 0 AND capacity*60),
    rate numeric(15,3) NOT NULL CHECK (rate>=0),
    threshold numeric(15,3) NOT NULL,
    target numeric(15,3) NOT NULL,
    PRIMARY KEY(industry_id,commodity_id,direction),
    CONSTRAINT configured_flow FOREIGN KEY(industry_id,commodity_id,direction)
        REFERENCES industry_flow(industry_id,commodity_id,direction),
    CHECK (threshold>=0 AND target>=threshold AND target<=capacity)
);
