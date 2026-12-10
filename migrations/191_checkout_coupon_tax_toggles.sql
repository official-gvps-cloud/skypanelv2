-- Migration 191: Checkout coupon and tax system kill switches
--
-- Runtime on/off rows in platform_integrations, same pattern as Enhance /
-- Linode / support chat. Default enabled so existing checkouts keep applying
-- coupons and tax until an admin flips the header switch.

INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
VALUES
  (
    'checkout_coupons',
    'Checkout coupons',
    'First-order promotional codes at wallet top-up, VPS create, hosting purchase, and App Platform purchase.',
    true,
    ARRAY[]::text[]
  ),
  (
    'checkout_tax',
    'Checkout tax',
    'Exclusive country/region tax rates at wallet top-up, VPS create, hosting purchase, and App Platform purchase.',
    true,
    ARRAY[]::text[]
  )
ON CONFLICT (slug) DO NOTHING;
