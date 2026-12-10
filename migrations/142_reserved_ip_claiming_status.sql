-- Migration 142: Add 'claiming' status for reserved IP create-time holds
--
-- claimReservedIpForCreate previously only SELECT … FOR UPDATE then released
-- the lock before Linode create + link. Concurrent creates could both pass
-- claim for the same unassigned IP. A short-lived 'claiming' status holds the
-- row until linkReservedIpToVps (or releaseReservedIpClaim on failure).

ALTER TABLE reserved_ips
  DROP CONSTRAINT IF EXISTS reserved_ips_status_check;

ALTER TABLE reserved_ips
  ADD CONSTRAINT reserved_ips_status_check
  CHECK (status IN ('active', 'claiming', 'releasing', 'released', 'suspended'));

DROP INDEX IF EXISTS reserved_ips_provider_address_live_uidx;

CREATE UNIQUE INDEX reserved_ips_provider_address_live_uidx
  ON reserved_ips (provider, address)
  WHERE status IN ('active', 'claiming', 'releasing', 'suspended');

COMMENT ON COLUMN reserved_ips.status IS
  'active=billable hold; claiming=in-flight VPS create bind; releasing=provider unreserve; released=soft-deleted; suspended=wallet depleted';
