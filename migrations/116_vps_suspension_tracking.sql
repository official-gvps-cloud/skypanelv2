-- Migration 116: Track wallet-depletion VPS suspensions
--
-- Background: when a customer's prepaid wallet can no longer cover a VPS's
-- hourly cost, BillingService now suspends the instance (shuts it down on the
-- provider + flips status to 'suspended') instead of silently recording a
-- 'failed' billing cycle forever. Previously the only suspension path was the
-- egress-credit subsystem, which reused the bare 'suspended' status string.
--
-- These columns distinguish WHY an instance was suspended so that:
--  - wallet-funded top-ups auto-resume only 'wallet_depleted' suspensions
--    (never 'insufficient_egress_credits', which is a separate subsystem);
--  - the manual power-on route can tell billing suspensions from others and
--    re-check the wallet before allowing a boot;
--  - support can see when an instance went down.
--
-- Idempotent (IF NOT EXISTS). No data backfill needed — pre-existing
-- 'suspended' rows simply have NULL suspended_reason and are treated as
-- non-wallet suspensions (not auto-resumed).

ALTER TABLE vps_instances
  ADD COLUMN IF NOT EXISTS suspended_reason varchar(50),
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz;

-- Partial index: only suspended rows are interesting to the resume query, so
-- this keeps that lookup cheap without bloating the index with running/offline
-- instances.
CREATE INDEX IF NOT EXISTS idx_vps_instances_suspended
  ON vps_instances(organization_id)
  WHERE status = 'suspended';
