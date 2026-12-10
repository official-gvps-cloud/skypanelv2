-- Migration: 078_volumes_global_pricing
-- Converts Block Storage volume pricing from a fictitious per-tier (SSD/NVMe) model
-- to a single global admin-configurable config (base cost + markup), matching how
-- linode actually bills volumes (one product: label + size GB + optional encryption).
-- Adds a billing cursor (last_billed_at) and an explicit encryption_enabled flag to
-- the existing `volumes` table so the hourly billing loop can charge from creation
-- until deletion, exactly mirroring the vps_instances hourly billing pattern.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Single-row global volume pricing config
--    Mirrors `vps_plans` base_price + markup_price semantics, but per-GB/month.
--    The single row is locked to TRUE via a CHECK + a uniqueness guard so only one
--    configuration can ever exist. Hourly rate = (base + markup) * size_gb / 730.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS volume_pricing (
    -- Singleton row: there must be exactly one config.
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CONSTRAINT volume_pricing_single_row CHECK (id = TRUE),
    -- What Linode charges us per GB per month (≈ $0.10/GB/mo).
    base_price_per_gb_month  NUMERIC(10, 4) NOT NULL DEFAULT 0.1000
        CHECK (base_price_per_gb_month >= 0),
    -- Our upcharge on top of base, per GB per month.
    markup_price_per_gb_month NUMERIC(10, 4) NOT NULL DEFAULT 0.0500
        CHECK (markup_price_per_gb_month >= 0),
    -- Min/max size per volume (Linode hard cap is 10240 GB / 10 TB).
    min_size_gb              INTEGER NOT NULL DEFAULT 10
        CHECK (min_size_gb >= 1),
    max_size_gb              INTEGER NOT NULL DEFAULT 10240
        CHECK (max_size_gb >= 1 AND max_size_gb >= min_size_gb),
    -- Linode caps the number of volumes attachable to one instance; admin can tighten.
    max_volumes_per_linode   INTEGER NOT NULL DEFAULT 8
        CHECK (max_volumes_per_linode >= 1),
    -- Master switch: when FALSE the customer "Add Volume" UI is hidden.
    is_active                BOOLEAN NOT NULL DEFAULT TRUE,
    -- Optional note shown to admins.
    notes                    TEXT,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  volume_pricing IS 'Singleton row controlling global Block Storage (volume) pricing: base cost + markup, per GB/month.';
COMMENT ON COLUMN volume_pricing.base_price_per_gb_month   IS 'What Linode charges the platform per GB per month.';
COMMENT ON COLUMN volume_pricing.markup_price_per_gb_month IS 'Profit margin added on top of base, per GB per month. Customer rate = base + markup.';
COMMENT ON COLUMN volume_pricing.max_volumes_per_linode    IS 'Maximum volumes a single VPS/linode may have attached.';

-- Seed the single row using Linode-realistic defaults
-- ($0.10/GB/mo base, +$0.05/GB/mo markup → customer pays $0.15/GB/mo).
INSERT INTO volume_pricing (id, base_price_per_gb_month, markup_price_per_gb_month, min_size_gb, max_size_gb, max_volumes_per_linode, is_active, notes)
VALUES (TRUE, 0.1000, 0.0500, 10, 10240, 8, TRUE,
        'Default: Linode base $0.10/GB/mo + $0.05/GB/mo markup. Edit to adjust margin.')
ON CONFLICT (id) DO NOTHING;

-- Update the singleton's updated_at on writes.
DROP TRIGGER IF EXISTS volume_pricing_updated_at ON volume_pricing;
CREATE TRIGGER volume_pricing_updated_at
    BEFORE UPDATE ON volume_pricing
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ---------------------------------------------------------------------------
-- 2) Billing cursor + encryption on `volumes`
--    `last_billed_at` is the hourly-billing cursor (NULL = never billed yet,
--    so first run bills from created_at). Mirrors vps_instances.last_billed_at.
--    `encryption_enabled` is the explicit boolean the create API accepts (the
--    legacy `encryption` varchar column is left in place but no longer used).
-- ---------------------------------------------------------------------------
ALTER TABLE volumes
    ADD COLUMN IF NOT EXISTS last_billed_at TIMESTAMPTZ;

ALTER TABLE volumes
    ADD COLUMN IF NOT EXISTS encryption_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_volumes_last_billed_at ON volumes (last_billed_at);

-- ---------------------------------------------------------------------------
-- 2b) volume_billing audit columns (status, payment link, metadata)
--     Matches the vps_billing_cycles ledger shape so volume billing rows carry
--     the same 'billed'/'failed' status + matching payment_transaction_id +
--     structured metadata as VPS billing rows.
-- ---------------------------------------------------------------------------
ALTER TABLE volume_billing ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'billed';
ALTER TABLE volume_billing ADD COLUMN IF NOT EXISTS payment_transaction_id UUID;
ALTER TABLE volume_billing ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_volume_billing_status ON volume_billing(status);
CREATE INDEX IF NOT EXISTS idx_volume_billing_payment_txn ON volume_billing(payment_transaction_id)
    WHERE payment_transaction_id IS NOT NULL;

-- Backfill any pre-existing rows so they read as 'billed' (they were created
-- under the old "successful-only" convention).
UPDATE volume_billing SET status = 'billed' WHERE status IS NULL OR status = '';

-- ---------------------------------------------------------------------------
-- 3) Status normalization (additive constraint)
--    Allow `deleting` / `deleted` lifecycle values used by the billing loop.
--    A CHECK is added (skipped if it would conflict with pre-existing rows).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'volumes_status_check'
    ) THEN
        ALTER TABLE volumes
            ADD CONSTRAINT volumes_status_check
            CHECK (status IN ('creating', 'active', 'resizing', 'detaching', 'deleting', 'deleted', 'failed'));
    END IF;
EXCEPTION WHEN duplicate_object THEN
    NULL;
END $$;

COMMIT;

-- Verify
SELECT 'volume_pricing' AS table_name, COUNT(*) AS row_count FROM volume_pricing;
SELECT 'volumes_columns' AS check_name,
       (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_name = 'volumes' AND column_name IN ('last_billed_at', 'encryption_enabled')) AS expected_2;
SELECT 'volume_billing_columns' AS check_name,
       (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_name = 'volume_billing' AND column_name IN ('status', 'payment_transaction_id', 'metadata')) AS expected_3;
