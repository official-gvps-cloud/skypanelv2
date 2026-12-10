-- Migration 122: retain six-decimal billing arithmetic in persisted money fields

ALTER TABLE wallets
  ALTER COLUMN balance TYPE DECIMAL(14,6) USING ROUND(balance::numeric, 6);

ALTER TABLE hosting_wallets
  ALTER COLUMN balance TYPE DECIMAL(14,6) USING ROUND(balance::numeric, 6);

ALTER TABLE payment_transactions
  ALTER COLUMN amount TYPE DECIMAL(14,6) USING ROUND(amount::numeric, 6);

ALTER TABLE billing_invoices
  ALTER COLUMN total_amount TYPE DECIMAL(14,6) USING ROUND(total_amount::numeric, 6);

ALTER TABLE vps_billing_cycles
  ALTER COLUMN total_amount TYPE DECIMAL(14,6) USING ROUND(total_amount::numeric, 6);

ALTER TABLE refunds
  ALTER COLUMN amount TYPE DECIMAL(14,6) USING ROUND(amount::numeric, 6);
