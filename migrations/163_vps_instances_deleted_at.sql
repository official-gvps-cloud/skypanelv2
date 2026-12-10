-- Add deleted_at timestamp to vps_instances so we can cap active-hours
-- calculations for soft-deleted VPS instead of counting forever.
ALTER TABLE vps_instances ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- Backfill: use updated_at as the best available proxy for when deletion happened.
UPDATE vps_instances
   SET deleted_at = updated_at
 WHERE status = 'deleted'
   AND deleted_at IS NULL;
