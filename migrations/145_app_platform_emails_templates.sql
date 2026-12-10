-- Migration 145: App Platform email templates + seed compose store templates
-- Cancelled template MUST NOT mention a refund or proration.

INSERT INTO email_templates (name, subject, html_body, text_body) VALUES
(
  'platform_welcome',
  'Your {{companyName}} App Server is ready',
  '<p>Hi {{displayName}},</p><p>Your App Platform server <strong>{{serverLabel}}</strong> is provisioning on the <strong>{{planName}}</strong> plan ({{deployType}}).</p>{{#if hostname}}<p><strong>Hostname:</strong> {{hostname}}</p>{{/if}}<p>Manage it in the control panel at <a href="{{panelUrl}}">{{panelUrl}}</a>.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

Your App Platform server {{serverLabel}} is provisioning on the {{planName}} plan ({{deployType}}).
{{#if hostname}}
Hostname: {{hostname}}
{{/if}}
Manage it in the control panel at {{panelUrl}}.

Thanks,
The {{companyName}} Team'
),
(
  'platform_renewal_failed',
  'Action required: {{companyName}} App Server billing failed',
  '<p>Hi {{displayName}},</p><p>We could not renew App Platform server <strong>{{serverLabel}}</strong>.</p><p><strong>Reason:</strong> {{reason}}</p><p>The server has been suspended (not destroyed). Add funds to your App Platform wallet and retry billing from the dashboard.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

We could not renew App Platform server {{serverLabel}}.

Reason: {{reason}}

The server has been suspended (not destroyed). Add funds to your App Platform wallet and retry billing from the dashboard.

Thanks,
The {{companyName}} Team'
),
(
  'platform_cancelled',
  'Your {{companyName}} App Server has been cancelled',
  '<p>Hi {{displayName}},</p><p>Your App Platform server <strong>{{serverLabel}}</strong> has been cancelled and will stop at the end of the current prepaid period.</p><p>Unused time is not refunded or prorated.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

Your App Platform server {{serverLabel}} has been cancelled and will stop at the end of the current prepaid period.

Unused time is not refunded or prorated.

Thanks,
The {{companyName}} Team'
)
ON CONFLICT (name) DO UPDATE SET
  subject = EXCLUDED.subject,
  html_body = EXCLUDED.html_body,
  text_body = EXCLUDED.text_body,
  updated_at = CURRENT_TIMESTAMP;

INSERT INTO platform_templates (
  slug, version, name, category, description, compose_yaml, env_schema, min_ram_mb, ports, featured, is_active
) VALUES
(
  'nginx',
  1,
  'Nginx',
  'Web',
  'Static file / reverse-proxy starter using the official nginx:alpine image.',
  $yaml$services:
  app:
    image: nginx:alpine
    ports:
      - "80:80"
    restart: unless-stopped
$yaml$,
  '[]'::jsonb,
  256,
  '[80]'::jsonb,
  true,
  true
),
(
  'whoami',
  1,
  'Whoami',
  'Utilities',
  'Tiny identity service that prints request headers. Useful for verifying deploys and custom domains.',
  $yaml$services:
  app:
    image: traefik/whoami
    ports:
      - "80:80"
    restart: unless-stopped
$yaml$,
  '[{"name":"WHOAMI_NAME","label":"Display name","required":false}]'::jsonb,
  256,
  '[80]'::jsonb,
  true,
  true
)
ON CONFLICT (slug, version) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  description = EXCLUDED.description,
  compose_yaml = EXCLUDED.compose_yaml,
  env_schema = EXCLUDED.env_schema,
  min_ram_mb = EXCLUDED.min_ram_mb,
  ports = EXCLUDED.ports,
  featured = EXCLUDED.featured,
  is_active = EXCLUDED.is_active,
  updated_at = now();
