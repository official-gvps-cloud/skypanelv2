-- Migration 185: Coupons, tax rules, and checkout quotes
--
-- Track B5 (promotions + tax) without a multi-product cart rewrite.
-- Coupons are first-order discounts (percent or fixed) at single-price
-- checkouts: wallet top-up, VPS create (first hour), hosting purchase,
-- and App Platform purchase. Org discount_percent (migration 095) still
-- applies first; tax is exclusive on the discounted amount.
--
-- coupon_redemptions is the audit trail and per-org use counter.
-- checkout_quotes snapshots a PayPal wallet top-up so capture can credit
-- the original subtotal while the customer paid the quoted total.
--
-- 180-184 are reserved by other waves. Append-only.

CREATE TABLE IF NOT EXISTS coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL,
  description TEXT,
  discount_type VARCHAR(16) NOT NULL
    CHECK (discount_type IN ('percent', 'fixed')),
  discount_value NUMERIC(12,4) NOT NULL
    CHECK (discount_value > 0),
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  max_uses INTEGER
    CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count INTEGER NOT NULL DEFAULT 0
    CHECK (uses_count >= 0),
  max_uses_per_org INTEGER
    CHECK (max_uses_per_org IS NULL OR max_uses_per_org > 0),
  min_subtotal NUMERIC(14,6)
    CHECK (min_subtotal IS NULL OR min_subtotal >= 0),
  applies_to VARCHAR(32) NOT NULL DEFAULT 'all'
    CHECK (applies_to IN ('all', 'wallet', 'vps', 'hosting', 'platform')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT coupons_percent_range CHECK (
    discount_type <> 'percent' OR discount_value <= 100
  ),
  CONSTRAINT coupons_validity_window CHECK (
    valid_from IS NULL OR valid_until IS NULL OR valid_from <= valid_until
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS coupons_code_lower_idx
  ON coupons (lower(code));

CREATE INDEX IF NOT EXISTS coupons_enabled_idx
  ON coupons (enabled)
  WHERE enabled = TRUE;

COMMENT ON TABLE coupons IS
  'Admin-managed promotional codes. Percent or fixed discount; first-order only at checkout. uses_count is incremented inside the same transaction as the wallet debit (or PayPal order create for wallet top-ups).';

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id UUID NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  order_kind VARCHAR(32) NOT NULL
    CHECK (order_kind IN ('wallet', 'vps', 'hosting', 'platform')),
  order_ref TEXT,
  subtotal NUMERIC(14,6) NOT NULL,
  discount_amount NUMERIC(14,6) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14,6) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14,6) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coupon_redemptions_coupon_org_idx
  ON coupon_redemptions (coupon_id, organization_id);

CREATE INDEX IF NOT EXISTS coupon_redemptions_org_idx
  ON coupon_redemptions (organization_id, created_at DESC);

COMMENT ON TABLE coupon_redemptions IS
  'Audit log of applied coupons. Counted per organization for max_uses_per_org enforcement.';

CREATE TABLE IF NOT EXISTS tax_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  country VARCHAR(8) NOT NULL,
  region VARCHAR(64),
  rate NUMERIC(7,4) NOT NULL
    CHECK (rate >= 0 AND rate <= 100),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS tax_rules_country_region_idx
  ON tax_rules (lower(country), lower(COALESCE(region, '')));

CREATE INDEX IF NOT EXISTS tax_rules_enabled_idx
  ON tax_rules (enabled, priority DESC)
  WHERE enabled = TRUE;

COMMENT ON TABLE tax_rules IS
  'Exclusive tax rates matched by ISO-3166 country (or * for default) and optional region. Higher priority wins among equally specific matches.';

CREATE TABLE IF NOT EXISTS checkout_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  kind VARCHAR(32) NOT NULL
    CHECK (kind IN ('wallet', 'vps', 'hosting', 'platform')),
  paypal_order_id TEXT,
  coupon_id UUID REFERENCES coupons(id) ON DELETE SET NULL,
  coupon_reserved BOOLEAN NOT NULL DEFAULT FALSE,
  credit_amount NUMERIC(14,6) NOT NULL,
  charge_amount NUMERIC(14,6) NOT NULL,
  breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  redeemed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS checkout_quotes_paypal_order_idx
  ON checkout_quotes (paypal_order_id)
  WHERE paypal_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS checkout_quotes_org_idx
  ON checkout_quotes (organization_id, created_at DESC);

COMMENT ON TABLE checkout_quotes IS
  'Wallet top-up quote snapshot. PayPal charges charge_amount; capture credits credit_amount (subtotal) and finalizes a reserved coupon.';
