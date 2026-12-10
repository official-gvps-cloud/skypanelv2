-- Migration: 079_volume_pricing_provider_neutral
-- Drops the upstream provider name out of the volume_pricing schema:
--   1. Introduces the provider-neutral column `max_volumes_per_provider`,
--      backfilled from the legacy `max_volumes_per_linode`.
--   2. Neutralizes the seed `notes` text written by migration 078 (which
--      mentioned the upstream provider by name).
--
-- The legacy `max_volumes_per_linode` column is left in place for one release
-- and kept in sync by the service layer so a rollback isn't a data-loss event.
-- A follow-up migration will drop it.

BEGIN;

-- 1. Add the new provider-neutral column (nullable for the backfill step).
ALTER TABLE volume_pricing
    ADD COLUMN IF NOT EXISTS max_volumes_per_provider INTEGER;

-- 2. Backfill from the legacy column.
UPDATE volume_pricing
SET max_volumes_per_provider = COALESCE(max_volumes_per_provider, max_volumes_per_linode);

-- 3. Lock the new column down with the same shape the legacy one had.
ALTER TABLE volume_pricing
    ALTER COLUMN max_volumes_per_provider SET NOT NULL,
    ALTER COLUMN max_volumes_per_provider SET DEFAULT 8;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'volume_pricing_max_volumes_per_provider_check'
    ) THEN
        ALTER TABLE volume_pricing
            ADD CONSTRAINT volume_pricing_max_volumes_per_provider_check
            CHECK (max_volumes_per_provider >= 1);
    END IF;
END $$;

-- 4. Neutralize the seed notes left over from migration 078.
UPDATE volume_pricing
SET notes = 'Default pricing. Edit to adjust base + markup.'
WHERE notes IS NOT NULL
  AND (notes ILIKE '%linode%');

COMMENT ON COLUMN volume_pricing.max_volumes_per_provider IS
    'Maximum volumes a single instance may have attached. Provider-neutral replacement for the legacy max_volumes_per_linode column.';

COMMIT;
