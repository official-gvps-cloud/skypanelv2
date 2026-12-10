-- Migration 147: App Platform store, web-service targeting, metrics, crons, rollback
-- Append-only, idempotent. Does not edit 144/145/146.

-- 1. Store catalog: compose templates vs. host-script server stacks (EasyPanel, Dokploy, ...).
ALTER TABLE platform_templates
  ADD COLUMN IF NOT EXISTS install_type varchar(20) NOT NULL DEFAULT 'compose',
  ADD COLUMN IF NOT EXISTS web_service varchar(100),
  ADD COLUMN IF NOT EXISTS web_port integer,
  ADD COLUMN IF NOT EXISTS icon_url text,
  ADD COLUMN IF NOT EXISTS docs_url text,
  ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS install_script text,
  ADD COLUMN IF NOT EXISTS claims_web_ports boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS admin_path varchar(255),
  ADD COLUMN IF NOT EXISTS is_builtin boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS builtin_version integer NOT NULL DEFAULT 1;

ALTER TABLE platform_templates
  DROP CONSTRAINT IF EXISTS platform_templates_install_type_check;
ALTER TABLE platform_templates
  ADD CONSTRAINT platform_templates_install_type_check
  CHECK (install_type IN ('compose', 'host_script'));

-- host_script templates carry a script, not a compose file; compose_yaml was
-- NOT NULL from 144, so host_script rows use a documented placeholder.
ALTER TABLE platform_templates
  ALTER COLUMN compose_yaml DROP NOT NULL;
ALTER TABLE platform_templates
  DROP CONSTRAINT IF EXISTS platform_templates_install_payload_check;
ALTER TABLE platform_templates
  ADD CONSTRAINT platform_templates_install_payload_check
  CHECK (
    (install_type = 'compose' AND compose_yaml IS NOT NULL)
    OR (install_type = 'host_script' AND install_script IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_platform_templates_install_type ON platform_templates(install_type);

-- 2. Server-side: stack mode (a host_script template took over the box) + latest metrics snapshot.
ALTER TABLE platform_servers
  ADD COLUMN IF NOT EXISTS stack_slug varchar(100),
  ADD COLUMN IF NOT EXISTS stack_installed_at timestamptz,
  ADD COLUMN IF NOT EXISTS stack_url text,
  ADD COLUMN IF NOT EXISTS agent_version varchar(20),
  ADD COLUMN IF NOT EXISTS metrics jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. App-side: resolved web service/port (frozen at deploy time so redeploys
--    are deterministic even if the template changes later), restart policy,
--    latest per-app metrics snapshot. resource_limits already exists (144).
ALTER TABLE platform_apps
  ADD COLUMN IF NOT EXISTS web_service varchar(100),
  ADD COLUMN IF NOT EXISTS web_port integer,
  ADD COLUMN IF NOT EXISTS restart_policy varchar(20) NOT NULL DEFAULT 'unless-stopped',
  ADD COLUMN IF NOT EXISTS metrics jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE platform_apps
  DROP CONSTRAINT IF EXISTS platform_apps_restart_policy_check;
ALTER TABLE platform_apps
  ADD CONSTRAINT platform_apps_restart_policy_check
  CHECK (restart_policy IN ('no', 'always', 'on-failure', 'unless-stopped'));

-- 4. Deployment rollback.
ALTER TABLE platform_deployments
  ADD COLUMN IF NOT EXISTS rollback_of uuid REFERENCES platform_deployments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS image_ref text;

CREATE INDEX IF NOT EXISTS idx_platform_deployments_rollback_of ON platform_deployments(rollback_of);

-- 5. Per-app scheduled tasks.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_cron_run_status') THEN
    CREATE TYPE platform_cron_run_status AS ENUM ('unknown', 'succeeded', 'failed');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS platform_app_crons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES platform_apps(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  label varchar(255) NOT NULL,
  schedule varchar(100) NOT NULL,
  command text NOT NULL,
  service varchar(100),
  enabled boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  last_status platform_cron_run_status NOT NULL DEFAULT 'unknown',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_app_crons_app ON platform_app_crons(app_id);
CREATE INDEX IF NOT EXISTS idx_platform_app_crons_org ON platform_app_crons(organization_id);

DROP TRIGGER IF EXISTS trigger_platform_app_crons_updated_at ON platform_app_crons;
CREATE TRIGGER trigger_platform_app_crons_updated_at
  BEFORE UPDATE ON platform_app_crons
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 6. New agent job/action activity types (see api/services/activityLogger.ts).
--    No enum to extend — activity_log.event_type is free text.

-- 7. Backfill web_service/web_port on the two pre-147 seed templates so
--    existing installs keep resolving the same way after this migration.
UPDATE platform_templates
SET web_service = 'app', web_port = 80, is_builtin = false
WHERE slug IN ('nginx', 'whoami') AND web_service IS NULL;
