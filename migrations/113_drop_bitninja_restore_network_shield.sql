-- Migration 113: Drop BitNinja residue + restore Network Shield (iptoasn)
--
-- BitNinja has been fully removed from the application (frontend, backend,
-- env, docs). This migration:
--   1. Drops the BitNinja-coupled malware scan event log + scan-lifecycle
--      columns on support_ticket_attachments (admin uploads are now staff-
--      trusted; md5 is kept for file-integrity/dedup).
--   2. Removes the BitNinja platform_settings keys.
--   3. Re-creates the Network Shield audit table + platform_settings row
--      (migration 109 dropped these when BitNinja took over; Network Shield
--      is now the sole in-app VPN/proxy/Tor blocker, fed by iptoasn + Tor).
--
-- Append-only: do not edit 092, 104, 108, 109, or 110. Historic activity_log
-- rows that reference bitninja.* / security.firewall.* / security.waf.* are
-- left in place for audit.

-- ---------------------------------------------------------------------------
-- 1. BitNinja malware-scan plumbing
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS malware_scan_events;

ALTER TABLE support_ticket_attachments
  DROP COLUMN IF EXISTS scan_status,
  DROP COLUMN IF EXISTS scan_source,
  DROP COLUMN IF EXISTS scan_verdict,
  DROP COLUMN IF EXISTS scanned_at;

-- idx_support_ticket_attachments_scan_status referenced a now-dropped column;
-- DROP IF EXISTS keeps this idempotent if it was already cascade-dropped.
DROP INDEX IF EXISTS idx_support_ticket_attachments_scan_status;

-- md5 (CHAR(32)) is kept — admin uploads still hash for integrity/dedup.

-- ---------------------------------------------------------------------------
-- 2. BitNinja platform_settings keys
-- ---------------------------------------------------------------------------
DELETE FROM platform_settings
  WHERE key IN ('bitninja_credentials', 'bitninja_servers', 'attachment_scan');

-- ---------------------------------------------------------------------------
-- 3. Network Shield (iptoasn) — re-create what 109 dropped
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS network_shield_hits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address inet NOT NULL,
  category varchar(20) NOT NULL
    CHECK (category IN ('vpn', 'proxy', 'tor')),
  reason text,
  request_path text,
  user_agent text,
  persisted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_network_shield_hits_created
  ON network_shield_hits (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_network_shield_hits_ip
  ON network_shield_hits (ip_address);

CREATE INDEX IF NOT EXISTS idx_network_shield_hits_category
  ON network_shield_hits (category);

COMMENT ON TABLE network_shield_hits IS
  'Audit log of Network Shield list matches (local VPN/proxy/Tor CIDR checks).';

INSERT INTO platform_settings (key, value)
VALUES (
  'network_shield',
  '{
      "enabled": false,
      "blockVpn": true,
      "blockTor": true,
      "blockProxy": true,
      "persistBlocks": false,
      "requireLists": false,
      "syncIntervalMs": 21600000
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;
