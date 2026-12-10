-- Migration 120: Billing Round 4 — egress pack payment uniqueness
--
-- Prevents concurrent /purchase/complete calls from double-applying the same
-- PayPal capture as egress GB. Partial unique index: NULL payment_transaction_id
-- rows (admin adjustments) remain allowed.

BEGIN;

-- Collapse accidental duplicate pack applications for the same payment before
-- adding the unique index. Keep the earliest row; delete extras.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY payment_transaction_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM egress_credit_packs
  WHERE payment_transaction_id IS NOT NULL
)
DELETE FROM egress_credit_packs ecp
USING ranked
WHERE ecp.id = ranked.id
  AND ranked.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_egress_credit_packs_payment_txn_unique
  ON egress_credit_packs (payment_transaction_id)
  WHERE payment_transaction_id IS NOT NULL;

COMMIT;
