-- Migration 184: Real invoicing — line items, due dates, tax, discount, payment history
--
-- billing_invoices today are HTML+JSONB receipts generated after wallet
-- debits (tax hardcoded 0). This extends them toward WiseCP-class AR
-- documents without replacing wallets / payment_transactions as the source
-- of truth for VPS hourly billing.
--
-- Editing line items, tax, discount, or recording invoice payments NEVER
-- credits or debits wallets. Hourly VPS/volume/egress billing continues to
-- run against the prepaid org wallet.
--
-- Safety: additive, IF NOT EXISTS / named-constraint guards, backfill
-- guarded so a re-run is a no-op.
--
-- billing_invoices_amount_paid_check is CHECK (amount_paid >= 0) — there is
-- no amount_paid <= total_amount bound. Existing receipts often have a
-- NEGATIVE total_amount: InvoiceService.generateInvoiceFromTransactions
-- stores signed net spend (−sum of wallet amounts), so a PayPal top-up or
-- any credit-heavy period is stored as total_amount < 0. Copying that into
-- amount_paid violates the check ("new row … violates check constraint
-- billing_invoices_amount_paid_check"). Backfill first (clamp paid to >= 0),
-- then install the check.

ALTER TABLE billing_invoices
  ADD COLUMN IF NOT EXISTS due_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'paid',
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(8,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(14,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(14,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(14,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(14,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS issued_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

-- Drop so a retried run can rewrite rows even if a prior attempt installed
-- the check (the runner rolls 184 back on failure, but this stays safe).
ALTER TABLE billing_invoices
  DROP CONSTRAINT IF EXISTS billing_invoices_amount_paid_check;

-- Existing rows are wallet receipts that were already collected. Stamp them
-- paid using issued_at IS NULL as the re-run guard. Clamp amount_paid so
-- credit-net invoices (total_amount < 0) keep amount_paid = 0.
UPDATE billing_invoices
SET
  subtotal = total_amount,
  amount_paid = GREATEST(total_amount, 0),
  tax_amount = 0,
  discount_amount = 0,
  tax_rate = 0,
  status = 'paid',
  issued_at = created_at,
  paid_at = created_at
WHERE issued_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_status_check'
  ) THEN
    ALTER TABLE billing_invoices
      ADD CONSTRAINT billing_invoices_status_check
      CHECK (status IN ('draft', 'issued', 'partial', 'paid', 'cancelled', 'overdue'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_tax_rate_check'
  ) THEN
    ALTER TABLE billing_invoices
      ADD CONSTRAINT billing_invoices_tax_rate_check
      CHECK (tax_rate >= 0 AND tax_rate <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_discount_amount_check'
  ) THEN
    ALTER TABLE billing_invoices
      ADD CONSTRAINT billing_invoices_discount_amount_check
      CHECK (discount_amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_amount_paid_check'
  ) THEN
    ALTER TABLE billing_invoices
      ADD CONSTRAINT billing_invoices_amount_paid_check
      CHECK (amount_paid >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_tax_amount_check'
  ) THEN
    ALTER TABLE billing_invoices
      ADD CONSTRAINT billing_invoices_tax_amount_check
      CHECK (tax_amount >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_billing_invoices_status
  ON billing_invoices(status);
CREATE INDEX IF NOT EXISTS idx_billing_invoices_due_date
  ON billing_invoices(due_date)
  WHERE due_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_billing_invoices_org_status
  ON billing_invoices(organization_id, status);

CREATE TABLE IF NOT EXISTS billing_invoice_line_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES billing_invoices(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  description text NOT NULL,
  quantity numeric(14,6) NOT NULL DEFAULT 1,
  unit_price numeric(14,6) NOT NULL DEFAULT 0,
  amount numeric(14,6) NOT NULL DEFAULT 0,
  tax numeric(14,6) NOT NULL DEFAULT 0,
  discount numeric(14,6) NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_invoice_line_items_description_check
    CHECK (char_length(btrim(description)) > 0),
  CONSTRAINT billing_invoice_line_items_quantity_check
    CHECK (quantity > 0),
  CONSTRAINT billing_invoice_line_items_tax_check
    CHECK (tax >= 0),
  CONSTRAINT billing_invoice_line_items_discount_check
    CHECK (discount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_billing_invoice_line_items_invoice
  ON billing_invoice_line_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_billing_invoice_line_items_org
  ON billing_invoice_line_items(organization_id);

CREATE TABLE IF NOT EXISTS billing_invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES billing_invoices(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  amount numeric(14,6) NOT NULL,
  method text NOT NULL DEFAULT 'manual',
  reference text,
  notes text,
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  payment_transaction_id uuid REFERENCES payment_transactions(id) ON DELETE SET NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_invoice_payments_amount_check
    CHECK (amount > 0),
  CONSTRAINT billing_invoice_payments_method_check
    CHECK (method IN ('wallet', 'paypal', 'manual', 'credit', 'bank', 'other'))
);

CREATE INDEX IF NOT EXISTS idx_billing_invoice_payments_invoice
  ON billing_invoice_payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_billing_invoice_payments_org
  ON billing_invoice_payments(organization_id);
CREATE INDEX IF NOT EXISTS idx_billing_invoice_payments_transaction
  ON billing_invoice_payments(payment_transaction_id)
  WHERE payment_transaction_id IS NOT NULL;

DROP TRIGGER IF EXISTS trigger_billing_invoices_updated_at ON billing_invoices;
CREATE TRIGGER trigger_billing_invoices_updated_at
  BEFORE UPDATE ON billing_invoices
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_billing_invoice_line_items_updated_at ON billing_invoice_line_items;
CREATE TRIGGER trigger_billing_invoice_line_items_updated_at
  BEFORE UPDATE ON billing_invoice_line_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
