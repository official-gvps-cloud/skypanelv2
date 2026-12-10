-- Migration 187: Support desk parity — departments, CSAT, guest-ticket token
--
-- WiseCP-class desk extras on top of the existing ticket stack
-- (SLA / macros / internal notes / bulk from 093–099 / 114):
--   * support_ticket_departments — admin-managed queues tickets can be filed into
--   * department_id on support_tickets (nullable, SET NULL on department delete)
--   * CSAT score + optional comment, stamped once on a closed ticket
--   * guest_access_token — capability secret for email-link return (view + reply
--     + CSAT without a session). Stored uniquely; never returned on customer
--     APIs (stripped in mapSupportTicketRow / mapListedTicketRow).
--
-- 186 is reserved for B6 (Client 360) if needed; this file is 187 so the two
-- tracks cannot collide.

CREATE TABLE IF NOT EXISTS support_ticket_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT support_ticket_departments_slug_unique UNIQUE (slug)
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_departments_active_order
  ON support_ticket_departments (is_active, display_order, name);

COMMENT ON TABLE support_ticket_departments IS
  'Admin-managed support queues. Tickets optionally point at one department.';

INSERT INTO support_ticket_departments (slug, name, description, is_active, display_order)
SELECT seed.slug, seed.name, seed.description, TRUE, seed.display_order
  FROM (
    VALUES
      ('general', 'General', 'Account questions and anything that does not fit another queue.', 10),
      ('technical', 'Technical', 'VPS, hosting, App Platform, and infrastructure issues.', 20),
      ('billing', 'Billing', 'Invoices, wallet top-ups, refunds, and payment issues.', 30),
      ('sales', 'Sales', 'New services, upgrades, and pre-sales questions.', 40)
  ) AS seed(slug, name, description, display_order)
 WHERE NOT EXISTS (
   SELECT 1 FROM support_ticket_departments d WHERE d.slug = seed.slug
 );

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES support_ticket_departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS csat_score SMALLINT,
  ADD COLUMN IF NOT EXISTS csat_comment TEXT,
  ADD COLUMN IF NOT EXISTS csat_submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS guest_access_token TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_csat_score_range'
  ) THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_csat_score_range
      CHECK (csat_score IS NULL OR (csat_score >= 1 AND csat_score <= 5));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_csat_requires_score'
  ) THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_csat_requires_score
      CHECK (csat_submitted_at IS NULL OR csat_score IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_support_tickets_department_id
  ON support_tickets (department_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_guest_access_token
  ON support_tickets (guest_access_token)
  WHERE guest_access_token IS NOT NULL;

COMMENT ON COLUMN support_tickets.department_id IS
  'Optional support queue. NULL means unassigned / legacy tickets.';
COMMENT ON COLUMN support_tickets.csat_score IS
  'Customer satisfaction 1–5, set once after the ticket is closed.';
COMMENT ON COLUMN support_tickets.csat_comment IS
  'Optional CSAT comment. Null until the customer submits a score.';
COMMENT ON COLUMN support_tickets.csat_submitted_at IS
  'When CSAT was recorded. Null means not yet rated.';
COMMENT ON COLUMN support_tickets.guest_access_token IS
  'Capability secret for /support/guest/:token email-link return. Strip from customer JSON.';
