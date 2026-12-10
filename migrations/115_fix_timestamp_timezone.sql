-- Migration 115: Fix timezone-sensitive expiry columns
--
-- email_verification_expires and reset_expires were created as
-- TIMESTAMP WITHOUT TIME ZONE (migrations 001 and 085). The app writes UTC
-- values via .toISOString() (e.g. "...T19:06:13.242Z"), but TIMESTAMP
-- WITHOUT TIME ZONE silently strips the Z suffix. The verification query
-- then compares this bare UTC literal against NOW(), which is evaluated in
-- the database session timezone (Europe/Berlin, UTC+2) — making every code
-- appear expired the instant it's created.
--
-- Fix: convert both columns to TIMESTAMPTZ. This is the PostgreSQL-native
-- way to store absolute time and is fully location-independent: the app
-- writes the same .toISOString() strings, NOW() returns the correct
-- instant regardless of server timezone, and comparisons always work.
--
-- AT TIME ZONE 'UTC' tells pg the existing bare timestamps are UTC values
-- (they were written by .toISOString()). Idempotent: re-running on columns
-- already TIMESTAMPTZ is a no-op.

ALTER TABLE users
  ALTER COLUMN email_verification_expires TYPE TIMESTAMPTZ
  USING email_verification_expires AT TIME ZONE 'UTC';

ALTER TABLE users
  ALTER COLUMN reset_expires TYPE TIMESTAMPTZ
  USING reset_expires AT TIME ZONE 'UTC';
