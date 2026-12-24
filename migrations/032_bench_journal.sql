-- SPDX-License-Identifier: AGPL-3.0-only
-- Retain the high water mark even after history rolls off or a device is unpaired.
CREATE TABLE IF NOT EXISTS bench_cursor (
    device text NOT NULL, stream text NOT NULL, last_seq bigint NOT NULL DEFAULT 0,
    PRIMARY KEY(device,stream)
);
CREATE TABLE IF NOT EXISTS bench_journal (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device text NOT NULL,
    observed timestamptz NOT NULL,
    message text NOT NULL
);
CREATE INDEX IF NOT EXISTS bench_journal_recent ON bench_journal(device,id DESC);
