-- Migration 099: SLA tracking, escalation flag, and archive on support_tickets
--
-- due_by is computed at ticket-creation time in code from a flat
-- priority-to-hours table (see SLA_HOURS_BY_PRIORITY in
-- api/routes/support.ts) -- not an admin-configurable policy table.
-- first_responded_at is set the first time a staff reply is posted.
-- resolved_at is set the first time status transitions to 'resolved'.
-- escalated/escalated_at are a simple admin toggle, distinct from priority --
-- not a workflow state machine.
-- archived_at powers soft-delete/archive as the default "remove from view"
-- action; hard DELETE remains available separately.

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS due_by TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_responded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escalated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_support_tickets_archived_at
  ON support_tickets (archived_at);

CREATE INDEX IF NOT EXISTS idx_support_tickets_escalated
  ON support_tickets (escalated)
  WHERE escalated = TRUE;
