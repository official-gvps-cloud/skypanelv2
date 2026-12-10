-- Migration 198: PayRam crypto payment intents
--
-- 1) payram_payment_intents — server-side record of every wallet top-up handed
--    to the self-hosted PayRam processor. Unlike PayPal (where the provider
--    order carries the binding in customId/invoiceId), PayRam binds via our own
--    intent id: it is sent as `invoiceID` at create-payment and echoed back as
--    `invoice_id` in every webhook, so intent.id IS the invoice id (no separate
--    column). reference_id is PayRam's id, stored after the create call.
--    payment_transactions keeps its settled-events-only CHECK (migration 017
--    deliberately removed 'pending'), so the pre-paid state lives here.
-- 2) Partial unique index on payment_transactions (payram) — the double-credit
--    guard for webhook/polling races, sibling of the paypal index (migration 118).

BEGIN;

CREATE TABLE IF NOT EXISTS payram_payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reference_id TEXT UNIQUE,
  amount_requested_usd DECIMAL(14,6) NOT NULL CHECK (amount_requested_usd > 0),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'partially_filled', 'filled', 'over_filled', 'cancelled')),
  filled_amount_usd DECIMAL(14,6) CHECK (filled_amount_usd >= 0),
  currency TEXT,
  confirmation_current INTEGER,
  confirmation_required INTEGER,
  expires_at TIMESTAMPTZ NOT NULL,
  credited_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE payram_payment_intents IS
  'Wallet top-up intents created against the self-hosted PayRam crypto processor. id doubles as the PayRam invoiceID; credited_at is set once the org wallet has been credited (idempotency anchor).';

COMMENT ON COLUMN payram_payment_intents.reference_id IS
  'PayRam payment reference (uuid-ish string), unique. NULL only in the window between intent insert and the PayRam create-payment response.';

CREATE INDEX IF NOT EXISTS idx_payram_intents_org_created
  ON payram_payment_intents (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payram_intents_open_expiry
  ON payram_payment_intents (expires_at)
  WHERE credited_at IS NULL AND status <> 'cancelled';

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_transactions_payram_reference_unique
  ON payment_transactions (provider_transaction_id)
  WHERE payment_provider = 'payram' AND provider_transaction_id IS NOT NULL;

COMMIT;
