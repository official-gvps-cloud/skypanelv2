-- Migration 144: App Platform (PaaS) schema
-- Dedicated Linode-backed Docker/Nixpacks servers sold as a separate monthly service.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_deploy_type') THEN
    CREATE TYPE platform_deploy_type AS ENUM ('docker', 'nixpacks');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_server_status') THEN
    CREATE TYPE platform_server_status AS ENUM (
      'provisioning', 'installing', 'ready', 'degraded', 'suspended', 'destroyed'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_app_kind') THEN
    CREATE TYPE platform_app_kind AS ENUM ('git', 'image', 'template');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_app_status') THEN
    CREATE TYPE platform_app_status AS ENUM (
      'pending', 'deploying', 'running', 'stopped', 'failed', 'deleted'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_domain_kind') THEN
    CREATE TYPE platform_domain_kind AS ENUM ('platform', 'custom');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_ssl_status') THEN
    CREATE TYPE platform_ssl_status AS ENUM ('pending', 'active', 'error');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_dns_status') THEN
    CREATE TYPE platform_dns_status AS ENUM ('pending', 'verified', 'error');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_deployment_status') THEN
    CREATE TYPE platform_deployment_status AS ENUM (
      'queued', 'running', 'succeeded', 'failed', 'cancelled'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_job_status') THEN
    CREATE TYPE platform_job_status AS ENUM (
      'queued', 'acked', 'running', 'succeeded', 'failed', 'cancelled'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'platform_billing_cycle_status') THEN
    CREATE TYPE platform_billing_cycle_status AS ENUM ('pending', 'paid', 'failed', 'cancelled');
  END IF;
END $$;

INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
VALUES (
  'app_platform',
  'App Platform',
  'Dedicated Linode app servers with Docker or Nixpacks deploys, GitHub git deploys, and a template store.',
  false,
  ARRAY['LINODE_API_TOKEN', 'RDNS_BASE_DOMAIN']::text[]
)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS platform_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(255) NOT NULL,
  slug varchar(100) NOT NULL UNIQUE,
  linode_type varchar(100) NOT NULL,
  vps_plan_id varchar(255),
  specifications jsonb NOT NULL DEFAULT '{}'::jsonb,
  price_monthly numeric(14,6) NOT NULL,
  min_ram_mb integer NOT NULL DEFAULT 2048,
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_plans_price_check CHECK (price_monthly >= 0),
  CONSTRAINT platform_plans_ram_check CHECK (min_ram_mb > 0)
);

CREATE INDEX IF NOT EXISTS idx_platform_plans_active ON platform_plans(is_active);

DROP TRIGGER IF EXISTS trigger_platform_plans_updated_at ON platform_plans;
CREATE TRIGGER trigger_platform_plans_updated_at
  BEFORE UPDATE ON platform_plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS platform_wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  balance numeric(14,6) NOT NULL DEFAULT 0,
  currency varchar(3) NOT NULL DEFAULT 'USD',
  low_balance_alert_threshold numeric(14,6),
  last_alert_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_wallets_balance_check CHECK (balance >= 0)
);

CREATE INDEX IF NOT EXISTS idx_platform_wallets_org_id ON platform_wallets(organization_id);

DROP TRIGGER IF EXISTS trigger_platform_wallets_updated_at ON platform_wallets;
CREATE TRIGGER trigger_platform_wallets_updated_at
  BEFORE UPDATE ON platform_wallets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

INSERT INTO platform_wallets (organization_id, balance, currency)
SELECT o.id, 0, 'USD'
FROM organizations o
ON CONFLICT (organization_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS platform_servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES platform_plans(id) ON DELETE SET NULL,
  vps_instance_id uuid REFERENCES vps_instances(id) ON DELETE SET NULL,
  provider_instance_id varchar(255),
  provider_id uuid REFERENCES service_providers(id) ON DELETE SET NULL,
  label varchar(255) NOT NULL,
  ipv4 inet,
  rdns_hostname varchar(255),
  deploy_type platform_deploy_type NOT NULL,
  status platform_server_status NOT NULL DEFAULT 'provisioning',
  region varchar(100),
  agent_enrolled_at timestamptz,
  last_heartbeat_at timestamptz,
  agent_error text,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  period_start timestamptz,
  period_end timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_servers_org ON platform_servers(organization_id);
CREATE INDEX IF NOT EXISTS idx_platform_servers_status ON platform_servers(status);
CREATE INDEX IF NOT EXISTS idx_platform_servers_vps ON platform_servers(vps_instance_id);

DROP TRIGGER IF EXISTS trigger_platform_servers_updated_at ON platform_servers;
CREATE TRIGGER trigger_platform_servers_updated_at
  BEFORE UPDATE ON platform_servers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS platform_agent_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL UNIQUE REFERENCES platform_servers(id) ON DELETE CASCADE,
  enroll_token_hash text,
  enroll_expires_at timestamptz,
  enroll_used_at timestamptz,
  device_token_hash text,
  token_rotated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trigger_platform_agent_credentials_updated_at ON platform_agent_credentials;
CREATE TRIGGER trigger_platform_agent_credentials_updated_at
  BEFORE UPDATE ON platform_agent_credentials
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS platform_apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES platform_servers(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind platform_app_kind NOT NULL,
  name varchar(255) NOT NULL,
  slug varchar(100) NOT NULL,
  image text,
  git_repo text,
  git_branch varchar(255),
  dockerfile_path varchar(255),
  template_id uuid,
  env_enc jsonb NOT NULL DEFAULT '{}'::jsonb,
  resource_limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  status platform_app_status NOT NULL DEFAULT 'pending',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (server_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_platform_apps_org ON platform_apps(organization_id);
CREATE INDEX IF NOT EXISTS idx_platform_apps_server ON platform_apps(server_id);

DROP TRIGGER IF EXISTS trigger_platform_apps_updated_at ON platform_apps;
CREATE TRIGGER trigger_platform_apps_updated_at
  BEFORE UPDATE ON platform_apps
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS platform_app_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES platform_apps(id) ON DELETE CASCADE,
  hostname varchar(255) NOT NULL,
  kind platform_domain_kind NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  ssl_status platform_ssl_status NOT NULL DEFAULT 'pending',
  dns_status platform_dns_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_app_domains_hostname_unique UNIQUE (hostname)
);

CREATE INDEX IF NOT EXISTS idx_platform_app_domains_app ON platform_app_domains(app_id);

DROP TRIGGER IF EXISTS trigger_platform_app_domains_updated_at ON platform_app_domains;
CREATE TRIGGER trigger_platform_app_domains_updated_at
  BEFORE UPDATE ON platform_app_domains
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_app_domains_one_primary
  ON platform_app_domains(app_id)
  WHERE is_primary = true;

CREATE TABLE IF NOT EXISTS platform_deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id uuid NOT NULL REFERENCES platform_apps(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source varchar(20) NOT NULL DEFAULT 'manual',
  commit_sha varchar(64),
  image_digest text,
  status platform_deployment_status NOT NULL DEFAULT 'queued',
  log_text text,
  error_message text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_deployments_source_check
    CHECK (source IN ('push', 'manual', 'template'))
);

CREATE INDEX IF NOT EXISTS idx_platform_deployments_app ON platform_deployments(app_id);
CREATE INDEX IF NOT EXISTS idx_platform_deployments_org ON platform_deployments(organization_id);

CREATE TABLE IF NOT EXISTS platform_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id uuid NOT NULL REFERENCES platform_servers(id) ON DELETE CASCADE,
  app_id uuid REFERENCES platform_apps(id) ON DELETE SET NULL,
  deployment_id uuid REFERENCES platform_deployments(id) ON DELETE SET NULL,
  action varchar(64) NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status platform_job_status NOT NULL DEFAULT 'queued',
  acked_at timestamptz,
  finished_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_jobs_server_status ON platform_jobs(server_id, status);
CREATE INDEX IF NOT EXISTS idx_platform_jobs_queued ON platform_jobs(server_id, created_at)
  WHERE status = 'queued';

DROP TRIGGER IF EXISTS trigger_platform_jobs_updated_at ON platform_jobs;
CREATE TRIGGER trigger_platform_jobs_updated_at
  BEFORE UPDATE ON platform_jobs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS platform_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug varchar(100) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  name varchar(255) NOT NULL,
  category varchar(100) NOT NULL DEFAULT 'Apps',
  icon text,
  description text,
  compose_yaml text NOT NULL,
  env_schema jsonb NOT NULL DEFAULT '[]'::jsonb,
  min_ram_mb integer NOT NULL DEFAULT 512,
  ports jsonb NOT NULL DEFAULT '[]'::jsonb,
  featured boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slug, version)
);

CREATE INDEX IF NOT EXISTS idx_platform_templates_active ON platform_templates(is_active, featured);

DROP TRIGGER IF EXISTS trigger_platform_templates_updated_at ON platform_templates;
CREATE TRIGGER trigger_platform_templates_updated_at
  BEFORE UPDATE ON platform_templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE platform_apps
  DROP CONSTRAINT IF EXISTS platform_apps_template_id_fkey;
ALTER TABLE platform_apps
  ADD CONSTRAINT platform_apps_template_id_fkey
  FOREIGN KEY (template_id) REFERENCES platform_templates(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS platform_github_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id bigint NOT NULL,
  account_login varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trigger_platform_github_installations_updated_at ON platform_github_installations;
CREATE TRIGGER trigger_platform_github_installations_updated_at
  BEFORE UPDATE ON platform_github_installations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS platform_billing_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  server_id uuid NOT NULL REFERENCES platform_servers(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES platform_plans(id) ON DELETE SET NULL,
  plan_name text NOT NULL,
  cycle_type varchar(20) NOT NULL DEFAULT 'renewal',
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  amount numeric(14,6) NOT NULL,
  currency varchar(10) NOT NULL DEFAULT 'USD',
  status platform_billing_cycle_status NOT NULL DEFAULT 'pending',
  failure_reason text,
  payment_transaction_id uuid REFERENCES payment_transactions(id) ON DELETE SET NULL,
  invoice_id uuid REFERENCES billing_invoices(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_billing_cycles_cycle_type_check
    CHECK (cycle_type IN ('initial', 'renewal', 'manual')),
  CONSTRAINT platform_billing_cycles_period_check
    CHECK (period_end > period_start),
  CONSTRAINT platform_billing_cycles_amount_check
    CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_platform_billing_cycles_org ON platform_billing_cycles(organization_id);
CREATE INDEX IF NOT EXISTS idx_platform_billing_cycles_server ON platform_billing_cycles(server_id);
CREATE INDEX IF NOT EXISTS idx_platform_billing_cycles_status ON platform_billing_cycles(status);

DROP TRIGGER IF EXISTS trigger_platform_billing_cycles_updated_at ON platform_billing_cycles;
CREATE TRIGGER trigger_platform_billing_cycles_updated_at
  BEFORE UPDATE ON platform_billing_cycles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

INSERT INTO predefined_permissions (name, category, description) VALUES
  ('platform_view', 'App Platform', 'View App Platform servers, apps, and deployments'),
  ('platform_manage', 'App Platform', 'Purchase, cancel, and manage App Platform servers and deploys')
ON CONFLICT (name) DO UPDATE SET
  category = EXCLUDED.category,
  description = EXCLUDED.description;

WITH role_defs(name, permissions) AS (
  VALUES
    (
      'owner',
      '["vps_view","vps_create","vps_delete","vps_manage","notes_view","notes_manage","ssh_keys_view","ssh_keys_manage","tickets_view","tickets_create","tickets_manage","billing_view","billing_manage","egress_view","egress_manage","members_manage","settings_manage","hosting_view","hosting_manage","platform_view","platform_manage"]'::jsonb
    ),
    (
      'admin',
      '["vps_view","vps_create","vps_delete","vps_manage","notes_view","notes_manage","ssh_keys_view","ssh_keys_manage","tickets_view","tickets_create","tickets_manage","billing_view","billing_manage","egress_view","egress_manage","members_manage","settings_manage","hosting_view","hosting_manage","platform_view","platform_manage"]'::jsonb
    ),
    (
      'billing_manager',
      '["billing_view","billing_manage","egress_view","egress_manage","hosting_view","platform_view","notes_view","tickets_view","tickets_create"]'::jsonb
    ),
    (
      'member',
      '["vps_view","vps_create","vps_manage","notes_view","notes_manage","ssh_keys_view","tickets_view","tickets_create","billing_view","egress_view","hosting_view","hosting_manage","platform_view","platform_manage"]'::jsonb
    ),
    (
      'vps_manager',
      '["vps_view","vps_create","vps_manage","notes_view","ssh_keys_view","ssh_keys_manage"]'::jsonb
    ),
    (
      'hosting_manager',
      '["hosting_view","hosting_manage","billing_view","notes_view","ssh_keys_view","tickets_view","tickets_create","egress_view"]'::jsonb
    ),
    (
      'platform_manager',
      '["platform_view","platform_manage","billing_view","notes_view","ssh_keys_view","tickets_view","tickets_create","egress_view"]'::jsonb
    ),
    (
      'support_agent',
      '["notes_view","tickets_view","tickets_create","tickets_manage","hosting_view","platform_view"]'::jsonb
    ),
    (
      'viewer',
      '["vps_view","notes_view","tickets_view","hosting_view","platform_view"]'::jsonb
    )
)
INSERT INTO organization_roles (organization_id, name, permissions, is_custom, created_at, updated_at)
SELECT org.id, role_defs.name, role_defs.permissions, false, NOW(), NOW()
FROM organizations org
CROSS JOIN role_defs
ON CONFLICT (organization_id, name) DO UPDATE SET
  permissions = EXCLUDED.permissions,
  is_custom = false,
  updated_at = NOW()
WHERE organization_roles.is_custom = false;

CREATE OR REPLACE FUNCTION seed_default_roles_for_organization(org_id UUID)
RETURNS VOID AS $$
BEGIN
  INSERT INTO organization_roles (organization_id, name, permissions, is_custom)
  VALUES
    (
      org_id,
      'owner',
      '["vps_view","vps_create","vps_delete","vps_manage","notes_view","notes_manage","ssh_keys_view","ssh_keys_manage","tickets_view","tickets_create","tickets_manage","billing_view","billing_manage","egress_view","egress_manage","members_manage","settings_manage","hosting_view","hosting_manage","platform_view","platform_manage"]'::jsonb,
      false
    ),
    (
      org_id,
      'admin',
      '["vps_view","vps_create","vps_delete","vps_manage","notes_view","notes_manage","ssh_keys_view","ssh_keys_manage","tickets_view","tickets_create","tickets_manage","billing_view","billing_manage","egress_view","egress_manage","members_manage","settings_manage","hosting_view","hosting_manage","platform_view","platform_manage"]'::jsonb,
      false
    ),
    (
      org_id,
      'billing_manager',
      '["billing_view","billing_manage","egress_view","egress_manage","hosting_view","platform_view","notes_view","tickets_view","tickets_create"]'::jsonb,
      false
    ),
    (
      org_id,
      'member',
      '["vps_view","vps_create","vps_manage","notes_view","notes_manage","ssh_keys_view","tickets_view","tickets_create","billing_view","egress_view","hosting_view","hosting_manage","platform_view","platform_manage"]'::jsonb,
      false
    ),
    (
      org_id,
      'vps_manager',
      '["vps_view","vps_create","vps_manage","notes_view","ssh_keys_view","ssh_keys_manage"]'::jsonb,
      false
    ),
    (
      org_id,
      'hosting_manager',
      '["hosting_view","hosting_manage","billing_view","notes_view","ssh_keys_view","tickets_view","tickets_create","egress_view"]'::jsonb,
      false
    ),
    (
      org_id,
      'platform_manager',
      '["platform_view","platform_manage","billing_view","notes_view","ssh_keys_view","tickets_view","tickets_create","egress_view"]'::jsonb,
      false
    ),
    (
      org_id,
      'support_agent',
      '["notes_view","tickets_view","tickets_create","tickets_manage","hosting_view","platform_view"]'::jsonb,
      false
    ),
    (
      org_id,
      'viewer',
      '["vps_view","notes_view","tickets_view","hosting_view","platform_view"]'::jsonb,
      false
    )
  ON CONFLICT (organization_id, name) DO UPDATE SET
    permissions = EXCLUDED.permissions,
    is_custom = false,
    updated_at = NOW()
  WHERE organization_roles.is_custom = false;

  UPDATE organization_members om
  SET role_id = r.id
  FROM organization_roles r
  WHERE om.organization_id = org_id
    AND om.role_id IS NULL
    AND r.organization_id = org_id
    AND r.is_custom = false
    AND r.name = om.role
    AND om.role IN ('owner', 'admin', 'member');

  UPDATE organization_members om
  SET role_id = r.id
  FROM organization_roles r
  WHERE om.organization_id = org_id
    AND om.role_id IS NULL
    AND r.organization_id = org_id
    AND r.is_custom = false
    AND r.name = 'viewer';
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION seed_default_roles_for_organization(UUID) IS
  'Seeds default roles including App Platform permissions for a given organization';
