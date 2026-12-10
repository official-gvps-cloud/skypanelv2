-- Migration 152: App Platform is Docker-only.
-- Existing nixpacks rows are flipped so create/install/git all share one path.
-- The enum stays (do not edit 144). Agents still reading DEPLOY_TYPE=nixpacks
-- need Settings → Reinstall agent after this backfill.

UPDATE platform_servers
SET deploy_type = 'docker',
    updated_at = now()
WHERE deploy_type = 'nixpacks';
