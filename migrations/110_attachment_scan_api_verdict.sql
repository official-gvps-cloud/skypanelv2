-- Migration 110: Attachment scan is BitNinja API verdict only (no hold timer).
--
-- Status model:
--   clean     — cloud hash scan said clean (downloadable)
--   unknown   — API returned unknown / unreachable (download blocked until recheck or admin)
--   malicious — flagged by BitNinja or admin
--   approved  — admin override of malicious/unknown (downloadable)
--   rejected  — known malware at upload (file deleted; audit row only)
--
-- Legacy:
--   pending  → unknown  (old hold-queue wait state)
--   released → clean    (old timeout auto-release; treat as clean)

UPDATE support_ticket_attachments
SET scan_status = 'clean',
    scan_source = COALESCE(scan_source, 'migrated-from-released')
WHERE scan_status = 'released';

UPDATE support_ticket_attachments
SET scan_status = 'unknown',
    scan_source = COALESCE(scan_source, 'migrated-from-pending')
WHERE scan_status = 'pending';

-- Replace CHECK constraint (name may vary; drop by finding on column).
DO $$
DECLARE
  cname text;
BEGIN
  SELECT con.conname INTO cname
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE rel.relname = 'support_ticket_attachments'
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) ILIKE '%scan_status%'
  LIMIT 1;

  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE support_ticket_attachments DROP CONSTRAINT %I', cname);
  END IF;
END $$;

ALTER TABLE support_ticket_attachments
  ADD CONSTRAINT support_ticket_attachments_scan_status_check
  CHECK (scan_status IN ('clean', 'unknown', 'malicious', 'approved', 'rejected', 'pending', 'released'));
-- pending/released kept in CHECK only so any mid-deploy rows still validate;
-- app no longer writes them. A later migration can drop them after all envs migrate.

-- Hold timer is retired; keep key for any residual readers but clear holdMinutes.
UPDATE platform_settings
SET value = jsonb_build_object('recheckOnly', true)
WHERE key = 'attachment_scan';
