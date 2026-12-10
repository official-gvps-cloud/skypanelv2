-- Migration 097: Support ticket attachments
--
-- Admin-side only for now (no customer-facing upload path per the admin
-- dashboard rebuild plan's explicit deferral). Files live on local disk under
-- UPLOAD_PATH/support-tickets/ (same convention as blog cover images and
-- documentation attachments); storage_key is the on-disk filename, never a
-- user-controlled path.

CREATE TABLE IF NOT EXISTS support_ticket_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  reply_id UUID REFERENCES support_ticket_replies(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_ticket_id
  ON support_ticket_attachments (ticket_id);

CREATE INDEX IF NOT EXISTS idx_support_ticket_attachments_reply_id
  ON support_ticket_attachments (reply_id);

COMMENT ON TABLE support_ticket_attachments IS
  'Files attached to a support ticket or a specific reply, admin-side only. storage_key is the on-disk filename under UPLOAD_PATH/support-tickets/.';
