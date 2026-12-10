-- Migration 148: App Platform per-server SSH keypair + per-domain Caddy options
-- Append-only, idempotent. Does not edit 144-147.

-- 1. Per-server ed25519 keypair. Public key kept for provisioning/rotation
--    bookkeeping; the copy the SSH bridge actually connects with lives on the
--    hidden vps_instances.configuration.auth.private_key_enc (same place
--    password_enc already lives), set alongside this at provision time.
ALTER TABLE platform_servers
  ADD COLUMN IF NOT EXISTS ssh_public_key text,
  ADD COLUMN IF NOT EXISTS ssh_private_key_enc text;

-- 2. Per-domain Caddy options: basic auth (bcrypt) and www<->apex redirect.
ALTER TABLE platform_app_domains
  ADD COLUMN IF NOT EXISTS basic_auth_user varchar(255),
  ADD COLUMN IF NOT EXISTS basic_auth_hash text,
  ADD COLUMN IF NOT EXISTS www_redirect boolean NOT NULL DEFAULT false;
