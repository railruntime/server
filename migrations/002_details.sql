ALTER TABLE equipment
    ADD COLUMN IF NOT EXISTS reporting_mark varchar(16) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS manufacturer varchar(100) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS classification varchar(80) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS notes varchar(2000) NOT NULL DEFAULT '';
