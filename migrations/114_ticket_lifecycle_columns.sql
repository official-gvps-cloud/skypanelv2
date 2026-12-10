-- Migration 114: Ticket completion + reopen bookkeeping
--
-- Migration 099 added due_by / first_responded_at / resolved_at, but nothing
-- ever recorded a *close* and nothing ever stopped the SLA clock:
--   * resolved_at was stamped only by the admin route, and only for the
--     'resolved' status -- never for 'closed', and never by the customer-facing
--     PUT /api/support/tickets/:id/status (which stamped nothing at all).
--   * There was no closed_at column, so "when was this closed" was unrecoverable.
--   * Reopening a terminal ticket left the original due_by in place, so every
--     reopened ticket read as instantly SLA-breached.
--
-- closed_at completes the pair with resolved_at. reopened_at / reopen_count
-- record that a terminal ticket came back, so a fresh due_by (recomputed from
-- the ticket's current priority in api/lib/ticketLifecycle.ts) is attributable
-- rather than looking like the original target was silently moved.

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reopen_count INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN support_tickets.closed_at IS
  'Set the first time status transitions to closed; cleared on reopen. Pairs with resolved_at.';
COMMENT ON COLUMN support_tickets.reopened_at IS
  'Set when a terminal (resolved/closed) ticket transitions back to open/in_progress.';
COMMENT ON COLUMN support_tickets.reopen_count IS
  'Number of times this ticket has returned from a terminal status.';

-- Supports the SLA queue: the admin inbox sorts by due_by ASC while filtering
-- to the active (open + in_progress) statuses.
CREATE INDEX IF NOT EXISTS idx_support_tickets_status_due_by
  ON support_tickets (status, due_by)
  WHERE due_by IS NOT NULL;

-- Backfill completion timestamps for tickets that reached a terminal status
-- before this bookkeeping existed. updated_at is the closest available proxy
-- for when the transition happened; COALESCE keeps any real value already set.
UPDATE support_tickets
   SET resolved_at = COALESCE(resolved_at, updated_at)
 WHERE status = 'resolved'
   AND resolved_at IS NULL;

UPDATE support_tickets
   SET closed_at = COALESCE(closed_at, updated_at)
 WHERE status = 'closed'
   AND closed_at IS NULL;
