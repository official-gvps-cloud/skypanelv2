-- 197: Index payment_transactions(created_at).
--
-- The daily usage statement pass (api/services/usageStatementService.ts, run
-- from the hourly billing tick) and the wallet-balance window query both
-- filter payment_transactions by a created_at range. Until now the table's
-- only indexes were org_id, provider_capture_id and a partial unique on
-- provider_transaction_id, so every pass sequential-scanned the whole table
-- once an hour. VPS hourly billing adds ~24 rows per instance per day, so
-- that scan cost only grows.
CREATE INDEX IF NOT EXISTS idx_payment_transactions_created_at
  ON payment_transactions (created_at);
