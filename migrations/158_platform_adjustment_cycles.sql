-- 158: Allow mid-period App Platform adjustment cycles.
--
-- 149 added platform_billing_cycles_paid_period_uidx on (server_id, period_start)
-- WHERE status = 'paid' so concurrent renewal + wallet-top-up cannot double-debit
-- the initial/renewal row. 157 then introduced cycle_type = 'adjustment' for
-- prorated backup enable and plan-upgrade deltas. Those rows reuse the current
-- period_start, so Enable backups / resize hit:
--   duplicate key value violates unique constraint "platform_billing_cycles_paid_period_uidx"
--
-- Recreate the unique index so it still blocks a second paid initial/renewal for
-- the same period, but paid adjustment rows (backup enable, upgrade delta) can
-- coexist with that period's plan charge.
--
-- Append-only. Do not edit 149/157.

DROP INDEX IF EXISTS platform_billing_cycles_paid_period_uidx;

CREATE UNIQUE INDEX IF NOT EXISTS platform_billing_cycles_paid_period_uidx
  ON platform_billing_cycles (server_id, period_start)
  WHERE status = 'paid' AND cycle_type IN ('initial', 'renewal');
