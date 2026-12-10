-- Migration 086: Add source_category to rate_limit_ip_rules
--
-- Records *why* a blocked IP was blocked so the fraud source-block feature
-- (fraudGate + fraudBlockService) can distinguish FraudLabsPro-driven blocks
-- from manual admin blocks, and so the /blocked page + admin UI can show the
-- right reason. Existing rows default to 'manual'. Blocks created by the fraud
-- gate are permanent (expires_at IS NULL) by policy; admin-clear only.
--
-- Append-only: never edits existing data or schema objects beyond the additive
-- column + index below.

ALTER TABLE rate_limit_ip_rules
  ADD COLUMN IF NOT EXISTS source_category varchar(20)
    NOT NULL
    DEFAULT 'manual'
    CHECK (source_category IN ('manual', 'vpn', 'proxy', 'tor', 'high_score', 'fraud'));

-- Partial index: only non-manual rows are ever queried by source (the fraud
-- gate and admin fraud dashboard). Keeping 'manual' rows out keeps the index
-- small and the common admin-managed path index-free.
CREATE INDEX IF NOT EXISTS idx_rate_limit_ip_rules_source_category
  ON rate_limit_ip_rules (source_category)
  WHERE source_category <> 'manual';

COMMENT ON COLUMN rate_limit_ip_rules.source_category IS
  'Why this IP is blocked. manual = admin-managed; vpn/proxy/tor/high_score = FraudLabsPro-driven (registration or payment screen); fraud = payment-screen reject.';
