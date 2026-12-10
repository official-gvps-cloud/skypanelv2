-- Migration 162: Org-scoped Cloud Firewall registry (Linode firewall id ownership).
-- Enables unattached firewalls and multi-device attachment per org.

CREATE TABLE IF NOT EXISTS organization_firewalls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  linode_firewall_id INTEGER NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, linode_firewall_id)
);

CREATE INDEX IF NOT EXISTS organization_firewalls_org_idx
  ON organization_firewalls (organization_id);

CREATE INDEX IF NOT EXISTS organization_firewalls_linode_idx
  ON organization_firewalls (linode_firewall_id);

-- Backfill App Platform servers that already store a Linode firewall id.
INSERT INTO organization_firewalls (organization_id, linode_firewall_id, created_at, updated_at)
SELECT ps.organization_id, ps.firewall_id, NOW(), NOW()
FROM platform_servers ps
WHERE ps.firewall_id IS NOT NULL
  AND ps.firewall_id > 0
  AND ps.status <> 'destroyed'
ON CONFLICT (organization_id, linode_firewall_id) DO NOTHING;
