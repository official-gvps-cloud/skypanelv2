-- Migration 151: Persist the Linode public IPv6 (SLAAC) on App Platform servers.
-- Linode already assigns this at create; we previously only stored ipv4, so
-- custom-domain verify and the Domains tab could not offer AAAA.

ALTER TABLE platform_servers
  ADD COLUMN IF NOT EXISTS ipv6 inet;
