-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS linked boolean NOT NULL DEFAULT false;
