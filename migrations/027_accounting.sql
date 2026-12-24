-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE inventory
 ADD COLUMN IF NOT EXISTS unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK(unit_price BETWEEN 0 AND 1000000000),
 ADD COLUMN IF NOT EXISTS unit_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK(unit_cost BETWEEN 0 AND 1000000000);

-- Historical IDs deliberately survive retirement of an industry. Legacy receipts
-- have no price evidence and stay outside the statement.
ALTER TABLE freight_receipt
 ADD COLUMN IF NOT EXISTS supplier_id uuid,
 ADD COLUMN IF NOT EXISTS customer_id uuid,
 ADD COLUMN IF NOT EXISTS sale numeric(21,2),
 ADD COLUMN IF NOT EXISTS production_cost numeric(21,2),
 ADD COLUMN IF NOT EXISTS transfer_cost numeric(12,2);
CREATE INDEX IF NOT EXISTS receipt_economy ON freight_receipt(economy_id);

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='freight_receipt'::regclass
                   AND conname='receipt_accounting_complete') THEN
        ALTER TABLE freight_receipt ADD CONSTRAINT receipt_accounting_complete
          CHECK(num_nonnulls(supplier_id,customer_id,sale,production_cost,transfer_cost) IN (0,5));
    END IF;
END $$;
