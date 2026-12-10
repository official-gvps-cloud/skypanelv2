-- Migration 100: Create billing_disputes table
--
-- Tracks a chargeback/dispute independently of the refunds table. A dispute
-- can be opened before any refund decision is made (or without ever leading
-- to one), so this is a dedicated sibling table rather than an overloaded
-- refunds.status value.

-- Idempotent ENUM creation: PostgreSQL has no IF NOT EXISTS for CREATE TYPE,
-- so wrap in a DO block that silently skips if the type already exists.
DO $$ BEGIN
  CREATE TYPE billing_dispute_status AS ENUM ('open', 'under_review', 'resolved', 'closed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS billing_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
  status billing_dispute_status NOT NULL DEFAULT 'open',
  reason text NOT NULL,
  resolution_notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_billing_disputes_org ON billing_disputes(organization_id);
CREATE INDEX IF NOT EXISTS idx_billing_disputes_status ON billing_disputes(status);
CREATE INDEX IF NOT EXISTS idx_billing_disputes_transaction ON billing_disputes(transaction_id);

-- Reuses update_updated_at_column(), already created by migration 059.
DROP TRIGGER IF EXISTS trigger_billing_disputes_updated_at ON billing_disputes;
CREATE TRIGGER trigger_billing_disputes_updated_at
  BEFORE UPDATE ON billing_disputes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
