-- Migration 118: Billing correctness hardening
--
-- 1) credited_at on payment_transactions — proves wallet credit finished so
--    finalizeSuccessfulCapture can idempotently retry after a crash between
--    PayPal capture and local credit (status='completed' alone is not enough).
-- 2) Partial unique index on PayPal provider_transaction_id — prevents concurrent
--    finalize from inserting two rows and double-crediting the wallet.
-- 3) volumes.status may be 'suspended' when hourly billing fails for insufficient
--    wallet balance (mirrors VPS wallet_depleted behavior).

BEGIN;

ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS credited_at TIMESTAMPTZ;

COMMENT ON COLUMN payment_transactions.credited_at IS
  'Set when the wallet (main or hosting) has been credited for this PayPal capture. NULL means capture may be recorded but credit is still pending/missing.';

-- Backfill: existing completed PayPal rows are treated as already credited so
-- retries do not double-credit historical top-ups.
UPDATE payment_transactions
SET credited_at = COALESCE(updated_at, created_at, NOW())
WHERE payment_provider = 'paypal'
  AND status = 'completed'
  AND credited_at IS NULL
  AND provider_transaction_id IS NOT NULL;

-- Collapse accidental duplicate PayPal order rows before adding the unique index.
-- Keep the earliest completed/credited row; mark extras cancelled.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY provider_transaction_id
      ORDER BY
        (credited_at IS NOT NULL) DESC,
        (status = 'completed') DESC,
        created_at ASC
    ) AS rn
  FROM payment_transactions
  WHERE payment_provider = 'paypal'
    AND provider_transaction_id IS NOT NULL
)
UPDATE payment_transactions pt
SET status = 'cancelled',
    updated_at = NOW(),
    metadata = COALESCE(pt.metadata, '{}'::jsonb) || jsonb_build_object(
      'deduped_by_migration', '118',
      'deduped_at', NOW()
    )
FROM ranked
WHERE pt.id = ranked.id
  AND ranked.rn > 1
  AND pt.status <> 'cancelled';

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_transactions_paypal_order_unique
  ON payment_transactions (provider_transaction_id)
  WHERE payment_provider = 'paypal'
    AND provider_transaction_id IS NOT NULL;

-- Allow volume suspension on insufficient wallet balance
ALTER TABLE volumes DROP CONSTRAINT IF EXISTS volumes_status_check;
ALTER TABLE volumes
  ADD CONSTRAINT volumes_status_check
  CHECK (status IN (
    'creating', 'active', 'resizing', 'detaching', 'deleting', 'deleted', 'failed', 'suspended'
  ));

COMMIT;
