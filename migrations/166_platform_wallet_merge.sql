-- 166: Merge the App Platform wallet into the main org wallet.
--
-- App Platform purchases, renewals, upgrades, and add-ons now debit the main
-- `wallets` balance (see platformBillingService). Sweep every remaining
-- platform_wallets balance into the org's main wallet with an auditable
-- ledger row, then zero the platform wallet. The table itself stays for
-- audit history; its low-balance alert columns were never referenced by code.
--
-- Both balances are DECIMAL(14,6) — the sweep is precision-safe.

INSERT INTO wallets (organization_id, balance, currency)
SELECT p.organization_id, 0, 'USD'
FROM platform_wallets p
ON CONFLICT (organization_id) DO NOTHING;

WITH moved AS (
  UPDATE wallets w
  SET balance = w.balance + p.balance,
      updated_at = NOW()
  FROM platform_wallets p
  WHERE p.organization_id = w.organization_id
    AND p.balance > 0
  RETURNING w.organization_id, p.balance AS moved_amount, w.balance AS balance_after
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
  'App Platform wallet merged into main wallet',
  jsonb_build_object(
    'wallet_type', 'main',
    'source_wallet_type', 'platform',
    'merge_migration', true,
    'balance_before', balance_after - moved_amount,
    'balance_after', balance_after
  )
FROM moved;

UPDATE platform_wallets
SET balance = 0, updated_at = NOW()
WHERE balance > 0;
