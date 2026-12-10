-- Migration 146: App Platform ops — SSH auth shape, template ports, indexes, emails
-- Do not edit 144/145. This migration is append-only and idempotent.

-- 1. Rewrite hidden platform VMs to the VPS SSH auth object.
UPDATE vps_instances
SET configuration = (
      (COALESCE(configuration, '{}'::jsonb) - 'password_enc')
      || jsonb_build_object(
           'auth', jsonb_build_object(
             'method', 'password',
             'user', COALESCE(configuration->'auth'->>'user', 'root'),
             'password_enc', COALESCE(
               NULLIF(configuration->'auth'->>'password_enc', ''),
               configuration->>'password_enc'
             )
           )
         )
    )
WHERE COALESCE(configuration->>'billingMode', '') = 'platform_included'
  AND (
    configuration ? 'password_enc'
    OR COALESCE(configuration->'auth'->>'password_enc', '') <> ''
  );

-- 2. Stop seeded templates from binding host :80 (Caddy owns 80/443).
UPDATE platform_templates
SET compose_yaml = replace(compose_yaml, '"80:80"', '"127.0.0.1::80"'),
    updated_at = now()
WHERE slug IN ('nginx', 'whoami')
  AND compose_yaml LIKE '%"80:80"%';

-- 3. Persist agent job logs independently of deployments.
ALTER TABLE platform_jobs
  ADD COLUMN IF NOT EXISTS log_text text;

-- 4. Partial indexes for renewals and git webhook matching.
CREATE INDEX IF NOT EXISTS idx_platform_servers_period_end
  ON platform_servers (period_end)
  WHERE status NOT IN ('destroyed');

CREATE INDEX IF NOT EXISTS idx_platform_apps_git_repo
  ON platform_apps (git_repo)
  WHERE kind = 'git' AND status <> 'deleted' AND git_repo IS NOT NULL;

-- 5. One GitHub App installation id globally.
DELETE FROM platform_github_installations a
USING platform_github_installations b
WHERE a.installation_id = b.installation_id
  AND a.ctid < b.ctid;

CREATE UNIQUE INDEX IF NOT EXISTS platform_github_installations_installation_id_uidx
  ON platform_github_installations (installation_id);

-- 6. Soft-deleted apps can reuse a slug.
ALTER TABLE platform_apps DROP CONSTRAINT IF EXISTS platform_apps_server_id_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS platform_apps_server_slug_live_uidx
  ON platform_apps (server_id, slug)
  WHERE status <> 'deleted';

-- 7. platform_manager can fund the App Platform wallet.
UPDATE organization_roles
SET permissions = permissions || '["billing_manage"]'::jsonb,
    updated_at = now()
WHERE name = 'platform_manager'
  AND NOT (permissions @> '["billing_manage"]'::jsonb);

-- 8. Welcome copy after hostname exists; renewal-failed asks for wallet funds (no fake retry).
UPDATE email_templates
SET
  html_body = '<p>Hi {{displayName}},</p><p>Your App Platform server <strong>{{serverLabel}}</strong> is ready on the <strong>{{planName}}</strong> plan ({{deployType}}).</p>{{#if hostname}}<p><strong>Hostname:</strong> {{hostname}}</p>{{/if}}<p>Manage it in the control panel at <a href="{{panelUrl}}">{{panelUrl}}</a>.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  text_body = E'Hi {{displayName}},\n\nYour App Platform server {{serverLabel}} is ready on the {{planName}} plan ({{deployType}}).\n{{#if hostname}}\nHostname: {{hostname}}\n{{/if}}\nManage it in the control panel at {{panelUrl}}.\n\nThanks,\nThe {{companyName}} Team',
  updated_at = CURRENT_TIMESTAMP
WHERE name = 'platform_welcome';

UPDATE email_templates
SET
  html_body = '<p>Hi {{displayName}},</p><p>We could not renew App Platform server <strong>{{serverLabel}}</strong>.</p><p><strong>Reason:</strong> {{reason}}</p><p>The server has been suspended (not destroyed). Add funds to your App Platform wallet. Billing retries automatically after a successful top-up.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  text_body = E'Hi {{displayName}},\n\nWe could not renew App Platform server {{serverLabel}}.\n\nReason: {{reason}}\n\nThe server has been suspended (not destroyed). Add funds to your App Platform wallet. Billing retries automatically after a successful top-up.\n\nThanks,\nThe {{companyName}} Team',
  updated_at = CURRENT_TIMESTAMP
WHERE name = 'platform_renewal_failed';
