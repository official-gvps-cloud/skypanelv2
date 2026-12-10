-- Migration 165: Per-app deploy webhook for App Platform
--
-- Customers can trigger a redeploy of an app from any CI system by POSTing to
-- /api/platform/deploy/:appId with a secret per-app token (Bearer or
-- X-Deploy-Token header). The token is stored SHA-256 hashed — the plaintext is
-- returned exactly once when generated or rotated.
--
-- This migration adds:
-- 1. deploy webhook token/timestamp columns on platform_apps
-- 2. 'webhook' to the platform_deployments.source CHECK (drop + re-add)

-- ═══════════════════════════════════════════════════════════════════════
-- 1. platform_apps: deploy webhook token (hash only, never plaintext)
-- ═══════════════════════════════════════════════════════════════════════

ALTER TABLE platform_apps
  ADD COLUMN IF NOT EXISTS deploy_webhook_token_hash varchar(64),
  ADD COLUMN IF NOT EXISTS deploy_webhook_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS deploy_webhook_rotated_at timestamptz,
  ADD COLUMN IF NOT EXISTS deploy_webhook_last_used_at timestamptz;

-- ═══════════════════════════════════════════════════════════════════════
-- 2. platform_deployments.source: accept 'webhook'
-- ═══════════════════════════════════════════════════════════════════════

ALTER TABLE platform_deployments DROP CONSTRAINT IF EXISTS platform_deployments_source_check;

ALTER TABLE platform_deployments
  ADD CONSTRAINT platform_deployments_source_check
  CHECK (source IN ('push', 'manual', 'template', 'webhook'));
