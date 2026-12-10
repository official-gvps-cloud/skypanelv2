-- Migration 095: Add organization-level billing overrides
--
-- Admin-editable per-org overrides. This migration only adds the columns and
-- makes them editable from the admin org form; the billing math that
-- consumes them (discounted rates, credit-limit enforcement) is a separate
-- section's job.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5,2)
    CHECK (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)),
  ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(12,2)
    CHECK (credit_limit IS NULL OR credit_limit >= 0),
  ADD COLUMN IF NOT EXISTS custom_pricing_notes TEXT;
