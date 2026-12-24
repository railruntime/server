-- SPDX-License-Identifier: AGPL-3.0-only
-- One rolling obligation per consuming inventory. Deadlines use elapsed
-- simulation minutes, independent of wall time and calendar edits.
ALTER TABLE inventory
 ADD COLUMN IF NOT EXISTS contract_amount numeric(15,3) NOT NULL DEFAULT 0 CHECK(contract_amount>=0),
 ADD COLUMN IF NOT EXISTS contract_minutes integer NOT NULL DEFAULT 0 CHECK(contract_minutes BETWEEN 0 AND 525600),
 ADD COLUMN IF NOT EXISTS contract_due bigint,
 ADD COLUMN IF NOT EXISTS contract_filled numeric(15,3) NOT NULL DEFAULT 0 CHECK(contract_filled>=0),
 ADD COLUMN IF NOT EXISTS late_percent integer NOT NULL DEFAULT 0 CHECK(late_percent BETWEEN 0 AND 100);

ALTER TABLE freight
 ADD COLUMN IF NOT EXISTS contract_due bigint,
 ADD COLUMN IF NOT EXISTS late_percent integer NOT NULL DEFAULT 0 CHECK(late_percent BETWEEN 0 AND 100);

ALTER TABLE freight_receipt
 ADD COLUMN IF NOT EXISTS late_minutes bigint,
 ADD COLUMN IF NOT EXISTS discount numeric(21,2) NOT NULL DEFAULT 0;
