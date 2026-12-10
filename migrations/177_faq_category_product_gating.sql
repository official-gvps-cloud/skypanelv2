-- Migration 177: Tag FAQ categories with the product they belong to so the
-- public FAQ can hide VPS / App Platform / hosting content when that product
-- is disabled from /admin/system/product-availability.
-- NULL product = always visible (Getting Started, Billing, Support, etc.).

ALTER TABLE faq_categories
  ADD COLUMN IF NOT EXISTS product TEXT;

ALTER TABLE faq_categories
  DROP CONSTRAINT IF EXISTS faq_categories_product_check;

ALTER TABLE faq_categories
  ADD CONSTRAINT faq_categories_product_check
  CHECK (product IS NULL OR product IN ('vps', 'app_platform', 'hosting'));

UPDATE faq_categories
SET product = 'vps'
WHERE product IS NULL AND LOWER(name) = 'vps hosting';

UPDATE faq_categories
SET product = 'app_platform'
WHERE product IS NULL AND LOWER(name) = 'app platform';

UPDATE faq_categories
SET product = 'hosting'
WHERE product IS NULL AND LOWER(name) = 'web hosting';
