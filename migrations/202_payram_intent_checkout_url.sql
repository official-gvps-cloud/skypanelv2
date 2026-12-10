-- Migration 202: persist the PayRam hosted-checkout URL per top-up intent
--
-- The checkout URL was previously returned by create-payment and held only in
-- PayRamTopupDialog state, so once the customer closed the dialog there was no
-- way back to an still-open checkout (the cancel toast promised a resume that
-- no UI could perform). Storing the URL lets /payments/payram/intents/latest
-- power the pending-top-up banner on /billing. Rows created before this
-- migration have NULL checkout_url; the service reconstructs those from
-- PAYRAM_BASE_URL + reference_id using PayRam's documented URL shape.

BEGIN;

ALTER TABLE payram_payment_intents
  ADD COLUMN IF NOT EXISTS checkout_url TEXT;

COMMENT ON COLUMN payram_payment_intents.checkout_url IS
  'PayRam hosted-checkout URL captured at create-payment time; NULL on pre-202 rows (reconstructed from PAYRAM_BASE_URL + reference_id at read time).';

COMMIT;
