-- "Show in search engines" switch (feature plan decision 4, decided 12 December 2026).
-- Additive only: one new column, false for everyone, so no page becomes listable until
-- its owner turns the switch on in Settings. IF NOT EXISTS keeps a second run harmless
-- (for example after the statement was run by hand in the Neon SQL editor).

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "allowSearchIndexing" BOOLEAN NOT NULL DEFAULT false;
