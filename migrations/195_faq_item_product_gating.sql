-- Migration 195: Item-level product gating for FAQ + answer scrubs.
--
-- FAQ gating was per-category only (migration 177). Product-specific items in
-- generic categories (Billing & Payments, Technical, Getting Started) still
-- leaked into the FAQ page and the AI support chat knowledge search when their
-- product is disabled. faq_items.product uses the same value set as
-- documentation_articles.product (migration 193):
--   NULL / 'vps' / 'app_platform' / 'hosting' / 'compute' (VPS or App Platform).

ALTER TABLE faq_items
  ADD COLUMN IF NOT EXISTS product TEXT;

ALTER TABLE faq_items
  DROP CONSTRAINT IF EXISTS faq_items_product_check;

ALTER TABLE faq_items
  ADD CONSTRAINT faq_items_product_check
  CHECK (product IS NULL OR product IN ('vps', 'app_platform', 'hosting', 'compute'));

-- Egress billing questions apply to VPS / App Platform compute only
UPDATE faq_items
SET product = 'compute'
WHERE product IS NULL
  AND category_id IN (SELECT id FROM faq_categories WHERE product IS NULL)
  AND question IN (
    'What is egress billing?',
    'What egress credit packs are available?',
    'How does hourly egress billing work?',
    'What happens if my egress credits run out?',
    'Is inbound network transfer billed?'
  );

-- Reserved IPs attach to VPS creation
UPDATE faq_items
SET product = 'vps'
WHERE product IS NULL
  AND category_id IN (SELECT id FROM faq_categories WHERE product IS NULL)
  AND question IN (
    'How is a reserved IP billed?',
    'What happens to my reserved IP if I delete the VPS?'
  );

-- Scrub product-specific wording from product-agnostic FAQ answers.
-- REPLACE() is a no-op when the source string is absent.

UPDATE faq_items SET answer = REPLACE(answer,
  'provides VPS hosting, dedicated servers, and managed services',
  'provides cloud hosting and managed services'),
  updated_at = NOW()
WHERE question = 'What is this platform?' AND product IS NULL;

UPDATE faq_items SET answer = REPLACE(answer,
  'You can point your domain to your VPS using A/AAAA records. We also support custom reverse DNS.',
  'You can point your domain to your services using A/AAAA records.'),
  updated_at = NOW()
WHERE question = 'Can I use my own domain?' AND product IS NULL;
