-- Keep the work history after freight orders and roster items are removed.
CREATE TABLE IF NOT EXISTS switching_claim (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id bigint NOT NULL REFERENCES operating_session(id),
    order_id bigint NOT NULL,
    actor text NOT NULL,
    car text NOT NULL,
    origin text NOT NULL,
    destination text NOT NULL,
    claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    outcome text NOT NULL DEFAULT 'active'
        CHECK(outcome IN ('active','released','delivered','cancelled','unfinished')),
    closed_at timestamptz,
    CHECK((outcome='active')=(closed_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_claim_per_order ON switching_claim(order_id) WHERE outcome='active';
CREATE INDEX IF NOT EXISTS crew_work ON switching_claim(session_id,id);
