-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE simulation
    ADD COLUMN IF NOT EXISTS rail_enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS rail_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK(rail_fee>=0),
    ADD COLUMN IF NOT EXISTS rail_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK(rail_cost>=0);

-- NULL distinguishes unpriced deliveries from an explicit zero rate.
ALTER TABLE freight_receipt
    ADD COLUMN IF NOT EXISTS rail_fee numeric(12,2),
    ADD COLUMN IF NOT EXISTS rail_cost numeric(12,2);

ALTER TABLE operating_session ADD COLUMN IF NOT EXISTS expense_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS rail_expense (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id bigint NOT NULL REFERENCES operating_session(id),
    economy_id text NOT NULL REFERENCES simulation(economy_id),
    label varchar(100) NOT NULL,
    amount numeric(12,2) NOT NULL CHECK(amount>0),
    actor text NOT NULL,
    voided_by text
);
CREATE INDEX IF NOT EXISTS expense_session ON rail_expense(session_id);
CREATE INDEX IF NOT EXISTS expense_economy ON rail_expense(economy_id);
