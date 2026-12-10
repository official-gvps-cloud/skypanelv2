-- Migration 149: App Platform GitHub install intents + renewal idempotency
-- Append-only, idempotent. Does not edit 144-148.

-- 1. Signed, single-use GitHub App install state (nonce hashed; plaintext
--    lives only in the HMAC-signed `state` query param GitHub round-trips).
CREATE TABLE IF NOT EXISTS platform_github_install_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nonce_hash text NOT NULL UNIQUE,
  return_to text,
  used_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_github_install_intents_org_open
  ON platform_github_install_intents (organization_id)
  WHERE used_at IS NULL;

-- 2. Webhook `installation.created` reserves the GitHub installation id so
--    the browser callback cannot bind an id that was never installed (or
--    already claimed by another org).
CREATE TABLE IF NOT EXISTS platform_github_pending_installs (
  installation_id bigint PRIMARY KEY,
  account_login varchar(255),
  claimed_organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_github_pending_installs_open
  ON platform_github_pending_installs (installation_id)
  WHERE claimed_organization_id IS NULL;

-- 3. One paid billing cycle per server period_start (renewal and initial).
--    Combined with SELECT … FOR UPDATE on platform_servers so concurrent
--    hourly renew + wallet-top-up retry cannot double-debit.
CREATE UNIQUE INDEX IF NOT EXISTS platform_billing_cycles_paid_period_uidx
  ON platform_billing_cycles (server_id, period_start)
  WHERE status = 'paid';
