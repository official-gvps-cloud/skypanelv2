-- Migration 171: App Platform service link on support tickets
--
-- Parity with VPS (009/010) and hosting (061/068): a live FK plus snapshots
-- so the ticket still reads after the server is renamed or destroyed.
-- Do not reuse vps_id — App Platform hosts are hidden platform_included VPS rows.

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS platform_server_id UUID
    REFERENCES platform_servers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS platform_server_label_snapshot VARCHAR(255),
  ADD COLUMN IF NOT EXISTS platform_server_ipv4_snapshot INET,
  ADD COLUMN IF NOT EXISTS platform_plan_name_snapshot VARCHAR(255);

CREATE INDEX IF NOT EXISTS idx_support_tickets_platform_server_id
  ON support_tickets(platform_server_id);

COMMENT ON COLUMN support_tickets.platform_server_id IS
  'App Platform server linked at ticket creation.';
COMMENT ON COLUMN support_tickets.platform_server_label_snapshot IS
  'platform_servers.label captured at create if a platform server was linked.';
COMMENT ON COLUMN support_tickets.platform_server_ipv4_snapshot IS
  'platform_servers.ipv4 captured at create (VPS vps_ip_snapshot parity).';
COMMENT ON COLUMN support_tickets.platform_plan_name_snapshot IS
  'platform_plans.name captured at create (hosting_plan_name_snapshot parity).';
