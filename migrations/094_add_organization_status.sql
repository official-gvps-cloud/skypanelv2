-- Migration 094: Add organization status (suspend/ban support)
-- Mirrors migration 075's user status pattern (active/inactive/suspended)
-- but for organizations, with a 'banned' state added since bans are
-- permanent/harsher than a suspension.
--
-- Reused as-is by later admin-rebuild sections (Billing dunning suspend
-- action, Security org-level ban) — do not add a second status column
-- elsewhere for the same concept.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'banned')),
  ADD COLUMN IF NOT EXISTS status_reason TEXT;

-- Backfill existing organizations to active
UPDATE organizations SET status = 'active' WHERE status IS NULL;

-- Index for filtering by status (partial: the common case is "active", so
-- only index the exceptions, same rationale as idx_users_status)
CREATE INDEX IF NOT EXISTS idx_organizations_status ON organizations (status) WHERE status != 'active';
