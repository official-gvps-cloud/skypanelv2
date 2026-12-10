-- Migration 199: PayRam on the AR ledger + scrub PayPal from seeded portal docs
--
-- 1) billing_invoice_payments_method_check (migration 184) predates the PayRam
--    rail and omits 'payram', so recording a PayRam payment against an admin
--    invoice fails with a check violation (SQLSTATE 23514). Recreate the
--    constraint with 'payram' included; 'paypal' stays for historical rows.
-- 2) Seeded documentation_articles/faq_items still tell customers to pay via
--    PayPal (PayPal was retired as a rail in favor of PayRam). REPLACE() is a
--    no-op when the phrase is absent, so these are idempotent on fresh DBs that
--    replay the old seeds and on live DBs alike.

BEGIN;

ALTER TABLE billing_invoice_payments DROP CONSTRAINT billing_invoice_payments_method_check;

ALTER TABLE billing_invoice_payments ADD CONSTRAINT billing_invoice_payments_method_check
  CHECK (method IN ('wallet', 'paypal', 'payram', 'manual', 'credit', 'bank', 'other'));

-- Phrase-level rewrites (also make card awareness explicit where it fits).
UPDATE documentation_articles SET
  content = REPLACE(content,
    '<li>Complete payment via PayPal</li>',
    '<li>Complete payment via PayRam (card or crypto)</li>'),
  updated_at = NOW()
WHERE content LIKE '%Complete payment via PayPal%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    '<p>We accept PayPal for payments. Add funds in <strong>Billing → Add Funds</strong>.</p>',
    '<p>We accept card and crypto payments via PayRam. Add funds in <strong>Billing → Add Funds</strong>.</p>'),
  updated_at = NOW()
WHERE content LIKE '%We accept PayPal for payments%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    'You can top it up via PayPal on the <a href="/billing">Billing</a> page.',
    'You can top it up with card or crypto on the <a href="/billing">Billing</a> page.'),
  updated_at = NOW()
WHERE content LIKE '%top it up via PayPal%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    '<li><strong>Wallet System</strong> — Add funds to your wallet via PayPal; charges deduct automatically</li>',
    '<li><strong>Wallet System</strong> — Add funds to your wallet with card or crypto; charges deduct automatically</li>'),
  updated_at = NOW()
WHERE content LIKE '%Add funds to your wallet via PayPal%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    '<li>Add funds via PayPal (minimum amount applies)</li>',
    '<li>Add funds with card or crypto (minimum amount applies)</li>'),
  updated_at = NOW()
WHERE content LIKE '%Add funds via PayPal%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    '<p>The platform accepts PayPal for all payments. You choose your PayPal account during checkout when you add funds to your wallet — open <strong>Billing</strong> and click <strong>Add Funds</strong>.</p>',
    '<p>The platform accepts card and crypto payments through PayRam. You choose your payment method during checkout when you add funds to your wallet — open <strong>Billing</strong> and click <strong>Add Funds</strong>.</p>'),
  updated_at = NOW()
WHERE content LIKE '%accepts PayPal for all payments%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    '<li><strong>Billing</strong> — Transparent prepaid billing with wallet, invoices, and PayPal integration</li>',
    '<li><strong>Billing</strong> — Transparent prepaid billing with wallet, invoices, and PayRam integration</li>'),
  updated_at = NOW()
WHERE content LIKE '%wallet, invoices, and PayPal integration%';

UPDATE documentation_articles SET
  content = REPLACE(content,
    '<li><strong>Deposit</strong> — Funds added via PayPal</li>',
    '<li><strong>Deposit</strong> — Funds added via card or crypto</li>'),
  updated_at = NOW()
WHERE content LIKE '%Funds added via PayPal%';

UPDATE documentation_articles SET
  summary = REPLACE(summary,
    'PayPal integration, wallet management, and transaction history.',
    'PayRam payments (card or crypto), wallet management, and transaction history.'),
  updated_at = NOW()
WHERE summary LIKE '%PayPal integration%';

-- Safety net for any PayPal mention the phrase list above did not cover.
UPDATE documentation_articles SET
  content = REPLACE(REPLACE(content, 'PayPal', 'PayRam'), 'Paypal', 'PayRam'),
  summary = REPLACE(REPLACE(summary, 'PayPal', 'PayRam'), 'Paypal', 'PayRam'),
  updated_at = NOW()
WHERE content ILIKE '%paypal%' OR summary ILIKE '%paypal%';

-- FAQ answers.
UPDATE faq_items SET
  answer = REPLACE(answer,
    'We accept PayPal for wallet top-ups. You can add funds to your wallet using credit/debit cards through PayPal''s secure payment gateway.',
    'We accept credit/debit cards and crypto (BTC, ETH, USDC, USDT and more) through PayRam, our payment processor. Add funds from the Billing page.'),
  updated_at = NOW()
WHERE question = 'What payment methods do you accept?';

UPDATE faq_items SET
  answer = REPLACE(answer,
    'complete the payment through PayPal.',
    'complete the payment through PayRam (card or crypto).'),
  updated_at = NOW()
WHERE question = 'How do I add funds to my wallet?';

UPDATE faq_items SET
  answer = REPLACE(answer,
    'You can top up your wallet via PayPal on the Billing page.',
    'You can top up your wallet with card or crypto on the Billing page.'),
  updated_at = NOW()
WHERE question = 'How is App Platform billed?';

-- Safety net for any remaining FAQ PayPal mentions.
UPDATE faq_items SET
  answer = REPLACE(REPLACE(answer, 'PayPal', 'PayRam'), 'Paypal', 'PayRam'),
  question = REPLACE(REPLACE(question, 'PayPal', 'PayRam'), 'Paypal', 'PayRam'),
  updated_at = NOW()
WHERE answer ILIKE '%paypal%' OR question ILIKE '%paypal%';

COMMIT;
