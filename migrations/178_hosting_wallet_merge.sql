-- 178: Merge the Enhance hosting wallet into the main org wallet.
--
-- Hosting plan purchases, trial conversions, renewals, and refunds now
-- debit/credit the main `wallets` balance (see hostingBillingService). Sweep
-- every remaining hosting_wallets balance into the org's main wallet with an
-- auditable ledger row, then zero the hosting wallet. The table itself stays
-- for audit history, matching the platform_wallets end state from migration
-- 166.
--
-- Both balances are DECIMAL(14,6) — the sweep is precision-safe.

INSERT INTO wallets (organization_id, balance, currency)
SELECT h.organization_id, 0, 'USD'
FROM hosting_wallets h
ON CONFLICT (organization_id) DO NOTHING;

WITH moved AS (
  UPDATE wallets w
  SET balance = w.balance + h.balance,
      updated_at = NOW()
  FROM hosting_wallets h
  WHERE h.organization_id = w.organization_id
    AND h.balance > 0
  RETURNING w.organization_id, h.balance AS moved_amount, w.balance AS balance_after
)
INSERT INTO payment_transactions (
  organization_id, amount, currency, payment_method, payment_provider,
  status, description, metadata
)
SELECT
  organization_id,
  moved_amount,
  'USD',
  'wallet_credit',
  'internal',
  'completed',
  'Hosting wallet merged into main wallet',
  jsonb_build_object(
    'wallet_type', 'main',
    'source_wallet_type', 'hosting',
    'merge_migration', true,
    'balance_before', balance_after - moved_amount,
    'balance_after', balance_after
  )
FROM moved;

UPDATE hosting_wallets
SET balance = 0, updated_at = NOW()
WHERE balance > 0;
