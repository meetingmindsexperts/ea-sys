-- Payee profile: a person's own payment details, kept for their next
-- reimbursement claim (Dec 1, 2026; docs/SPEAKER_REIMBURSEMENT.md §9).
--
-- 60 claims had been submitted by 46 people; 11 of them had filled the whole
-- form on two or more events, retyping the same passport and bank details each
-- time. One row per person per organisation, keyed by address (most speakers
-- never sign in). A submitted claim writes it; nothing reads it until the new
-- image runs.
--
-- FULLY ADDITIVE AND IDEMPOTENT. One new table with its unique index, and two
-- columns on SpeakerReimbursement that default to false, so the old container
-- (which never names them) goes on writing claims during a blue/green swap,
-- and a rollback simply stops reading them. Every statement is IF NOT EXISTS;
-- a re-run is a no-op.

SET lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS "PayeeProfile" (
  "id"                    TEXT NOT NULL,
  "organizationId"        TEXT NOT NULL,
  "email"                 TEXT NOT NULL,
  "fullName"              TEXT,
  "nationality"           TEXT,
  "passportNumber"        TEXT,
  "country"               TEXT,
  "bankDetails"           JSONB,
  "passportUrl"           TEXT,
  "passportFilename"      TEXT,
  "passportMimeType"      TEXT,
  "passportSize"          INTEGER,
  "passportUpdatedAt"     TIMESTAMP(3),
  "updatedVia"            TEXT NOT NULL,
  "sourceReimbursementId" TEXT,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayeeProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PayeeProfile_organizationId_email_key" ON "PayeeProfile"("organizationId", "email");

-- Which parts of a claim came from the profile, not from the form. A part
-- marked here is never sent back to the form's link (review of ba1a91f6c).
-- SpeakerReimbursement is a small table (under 100 rows on Dec 1, 2026).
ALTER TABLE "SpeakerReimbursement" ADD COLUMN IF NOT EXISTS "identityFromFile" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SpeakerReimbursement" ADD COLUMN IF NOT EXISTS "bankFromFile" BOOLEAN NOT NULL DEFAULT false;
