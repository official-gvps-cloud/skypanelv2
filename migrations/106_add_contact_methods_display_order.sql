-- Migration 106: Contact methods display order
--
-- Context: contact_methods already stores an admin-editable row per method
-- (method_type/title/description/config JSONB) with no CHECK constraint
-- limiting method_type to a fixed set — the "hardcoded enum" was purely in
-- api/routes/admin/contact.ts's express-validator rules, not the schema.
-- This migration adds the one real gap versus contact_categories' pattern:
-- an explicit display_order so newly admin-created methods (beyond the
-- original email/ticket/phone/office set) can be ordered like categories
-- already are, instead of falling back to alphabetical method_type sort.

ALTER TABLE contact_methods
  ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0;

-- Backfill existing rows with a stable order matching current alphabetical
-- behavior so nothing visibly reshuffles on deploy.
UPDATE contact_methods SET display_order = sub.rn
FROM (
  SELECT id, ROW_NUMBER() OVER (ORDER BY method_type ASC) - 1 AS rn
  FROM contact_methods
) sub
WHERE contact_methods.id = sub.id AND contact_methods.display_order = 0;

CREATE INDEX IF NOT EXISTS idx_contact_methods_display_order ON contact_methods(display_order);
