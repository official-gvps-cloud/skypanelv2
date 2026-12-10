-- Migration 098: Support ticket canned responses / macros
--
-- Flat list of reusable reply text. "Insert macro" in the admin reply
-- composer pastes `body` literally into the textbox -- not a templating
-- engine, no variable substitution.

CREATE TABLE IF NOT EXISTS support_ticket_macros (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_macros_category
  ON support_ticket_macros (category);
