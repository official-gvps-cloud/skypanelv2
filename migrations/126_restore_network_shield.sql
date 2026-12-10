-- Migration 126: Restore Network Shield (iptoasn ASN→IP + Tor lists)
--
-- Migration 123 dropped Network Shield after iptoasn.com was reported as
-- phishing. That report was a false positive; Cloudflare cleared the site.
-- This migration re-creates the audit table + platform_settings row.
--
-- Append-only: do not edit 092/109/113/123. Historic activity_log rows that
-- mention network_shield.* are left in place for audit.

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
  'Audit log of Network Shield list matches (local VPN/proxy/Tor CIDR checks via iptoasn + Tor).';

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
