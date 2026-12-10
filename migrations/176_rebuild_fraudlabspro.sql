-- Migration 176: Rebuild FraudLabsPro around dedicated IP decisions.
-- fraud_checks stays (historical screens preserved). rate_limit_ip_rules is
-- dropped without row copy — the new decision table starts empty.

ALTER TABLE fraud_checks
  ADD COLUMN IF NOT EXISTS is_disposable_email boolean,
  ADD COLUMN IF NOT EXISTS fraudlabspro_id varchar(64),
  ADD COLUMN IF NOT EXISTS decision_reason text,
  ADD COLUMN IF NOT EXISTS initial_action varchar(20),
  ADD COLUMN IF NOT EXISTS payment_order_id varchar(128),
  ADD COLUMN IF NOT EXISTS reviewed_by uuid,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fraud_checks_reviewed_by_fkey'
  ) THEN
    ALTER TABLE fraud_checks
      ADD CONSTRAINT fraud_checks_reviewed_by_fkey
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_fraud_checks_fraudlabspro_id
  ON fraud_checks (fraudlabspro_id)
  WHERE fraudlabspro_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fraud_checks_payment_order_id
  ON fraud_checks (payment_order_id)
  WHERE payment_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fraud_checks_ip_created
  ON fraud_checks (ip_address, created_at DESC);

UPDATE fraud_checks
SET fraudlabspro_id = COALESCE(
      NULLIF(raw_response->>'fraudlabspro_id', ''),
      NULLIF(raw_response->>'id', '')
    )
WHERE fraudlabspro_id IS NULL
  AND raw_response IS NOT NULL;

UPDATE fraud_checks
SET initial_action = action_taken
WHERE initial_action IS NULL
  AND action_taken IS NOT NULL;

UPDATE fraud_checks
SET decision_reason = CASE
  WHEN COALESCE(raw_response->>'is_vpn', raw_response->>'isVpn', '') IN ('Y', 'y', '1', 'true')
    THEN 'VPN usage detected'
  WHEN COALESCE(raw_response->>'is_proxy', raw_response->>'isProxy', '') IN ('Y', 'y', '1', 'true')
    THEN 'Proxy usage detected'
  WHEN COALESCE(raw_response->>'is_tor', raw_response->>'isTor', '') IN ('Y', 'y', '1', 'true')
    THEN 'TOR usage detected'
  WHEN COALESCE(
    raw_response->>'is_disposable_email',
    raw_response->>'email_domain_blacklist',
    raw_response->>'email_blacklist',
    ''
  ) IN ('Y', 'y', '1', 'true')
    THEN 'Disposable email detected'
  WHEN action_taken = 'blocked' THEN 'High fraud score'
  ELSE NULL
END
WHERE decision_reason IS NULL;

UPDATE fraud_checks
SET payment_order_id = NULLIF(raw_response->>'user_order_id', '')
WHERE payment_order_id IS NULL
  AND check_type = 'payment'
  AND raw_response IS NOT NULL
  AND COALESCE(raw_response->>'user_order_id', '') <> '';

CREATE OR REPLACE FUNCTION fraud_checks_protect_initial_action()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.initial_action IS DISTINCT FROM OLD.initial_action THEN
    NEW.initial_action := OLD.initial_action;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.initial_action IS NULL THEN
    NEW.initial_action := NEW.action_taken;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS fraud_checks_protect_initial_action ON fraud_checks;
CREATE TRIGGER fraud_checks_protect_initial_action
  BEFORE INSERT OR UPDATE ON fraud_checks
  FOR EACH ROW
  EXECUTE FUNCTION fraud_checks_protect_initial_action();

CREATE TABLE IF NOT EXISTS fraud_ip_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address inet NOT NULL,
  decision varchar(20) NOT NULL CHECK (decision IN ('trusted', 'blocked')),
  origin varchar(20) NOT NULL CHECK (origin IN ('manual', 'fraudlabspro')),
  reason text,
  risk_category varchar(32) CHECK (
    risk_category IS NULL OR risk_category IN (
      'manual', 'vpn', 'proxy', 'tor', 'high_score', 'fraud', 'disposable_email'
    )
  ),
  fraud_check_id uuid REFERENCES fraud_checks(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fraud_ip_decisions_ip_unique UNIQUE (ip_address)
);

CREATE INDEX IF NOT EXISTS idx_fraud_ip_decisions_decision
  ON fraud_ip_decisions (decision);

CREATE INDEX IF NOT EXISTS idx_fraud_ip_decisions_origin
  ON fraud_ip_decisions (origin);

CREATE INDEX IF NOT EXISTS idx_fraud_ip_decisions_expires_at
  ON fraud_ip_decisions (expires_at);

CREATE INDEX IF NOT EXISTS idx_fraud_ip_decisions_fraud_check_id
  ON fraud_ip_decisions (fraud_check_id)
  WHERE fraud_check_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'update_fraud_ip_decisions_updated_at'
  ) THEN
    CREATE TRIGGER update_fraud_ip_decisions_updated_at
      BEFORE UPDATE ON fraud_ip_decisions
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
  END IF;
END
$$;

COMMENT ON TABLE fraud_ip_decisions IS
  'FraudLabsPro-owned trusted/blocked IP decisions. Trusted IPs bypass fraudGate and FLP screening; FLP automation cannot overwrite trusted rows.';

COMMENT ON COLUMN fraud_checks.initial_action IS
  'Immutable first action_taken written at insert. Admin reviews change action_taken, not this column.';

COMMENT ON COLUMN fraud_checks.payment_order_id IS
  'PayPal order id for wallet-funding screens so capture can reuse the create-payment decision.';

DROP TABLE IF EXISTS rate_limit_ip_rules;
