-- Migration 092: Network Shield hit audit table
--
-- Local VPN/proxy/Tor blocking (networkShieldService) records each match
-- here so the admin Security Controls "Network Shield" tab can show recent
-- hits without depending on FraudLabsPro. List snapshots live on disk under
-- NETWORK_SHIELD_DATA_DIR; this table is audit-only.
--
-- Append-only: does not alter rate_limit_ip_rules (source_category already
-- supports vpn/proxy/tor from migration 086).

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
