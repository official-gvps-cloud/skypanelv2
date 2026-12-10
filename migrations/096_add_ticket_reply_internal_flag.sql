-- Migration 096: Internal/private staff notes on ticket replies
--
-- Adds a nullable-default-false flag so admins can post a reply that is only
-- visible to staff. Reuses the existing support_ticket_replies table + SSE
-- stream infrastructure instead of a parallel notes system. Customer-facing
-- routes (api/routes/support.ts) and the customer SSE stream MUST filter
-- is_internal = true rows/events out.

ALTER TABLE support_ticket_replies
  ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_support_ticket_replies_ticket_internal
  ON support_ticket_replies (ticket_id, is_internal);
