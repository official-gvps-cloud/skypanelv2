-- Migration 140: Allow re-reserve of previously released reserved IP addresses
--
-- Soft-released rows kept UNIQUE(provider, address), so when the provider
-- reissued the same address (common same-region on a shared account) INSERT
-- failed with 23505 and surfaced as an opaque 500.
-- Replace with a partial unique index that only covers live holds.

BEGIN;

ALTER TABLE reserved_ips
  DROP CONSTRAINT IF EXISTS reserved_ips_provider_address_key;

CREATE UNIQUE INDEX IF NOT EXISTS reserved_ips_provider_address_live_uidx
  ON reserved_ips (provider, address)
  WHERE status IN ('active', 'releasing', 'suspended');

COMMIT;
