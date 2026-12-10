-- Migration 121: preserve egress-credit purchase provenance for refunds

ALTER TABLE egress_credit_packs
  ADD COLUMN IF NOT EXISTS refund_rate_usd_per_gb DECIMAL(18,10);

UPDATE egress_credit_packs
SET refund_rate_usd_per_gb = amount_paid / NULLIF(credits_gb, 0)
WHERE adjustment_type = 'purchase'
  AND refund_rate_usd_per_gb IS NULL
  AND credits_gb > 0;

CREATE INDEX IF NOT EXISTS idx_egress_credit_packs_refund_provenance
  ON egress_credit_packs (organization_id, adjustment_type, created_at);
