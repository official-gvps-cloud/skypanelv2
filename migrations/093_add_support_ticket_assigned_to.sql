-- Migration 093: Add assigned_to to support_tickets
--
-- Context: PUT /support/tickets/:id/assign already writes to
-- support_tickets.assigned_to, but the column was never migrated, so the
-- endpoint has always thrown a SQL error at runtime. This adds the missing
-- column so ticket assignment actually works.

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_to ON support_tickets(assigned_to);
