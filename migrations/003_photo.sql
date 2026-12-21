ALTER TABLE equipment
    ADD COLUMN IF NOT EXISTS photo bytea CHECK (octet_length(photo) BETWEEN 1 AND 5242880),
    ADD COLUMN IF NOT EXISTS photo_version uuid;
