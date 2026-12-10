-- Migration 193: Article-level product gating for public documentation.
--
-- Category-level gating (vps-guide / volumes / app-platform / web-hosting
-- slugs) is not enough: VPS-specific articles also live in shared categories
-- (getting-started, account-management, billing-payments). Tag articles with
-- the product they belong to so docs lists, direct article fetches, file
-- downloads, and support-chat knowledge search hide them when that product is
-- disabled from /admin/catalog/product-availability.
--
-- product values:
--   NULL         -> always visible (product-agnostic article)
--   'vps'        -> visible when VPS (Linode) is enabled
--   'app_platform' -> visible when App Platform is enabled
--   'hosting'    -> visible when web hosting (Enhance) is enabled
--   'compute'    -> visible when VPS OR App Platform is enabled (egress billing)

ALTER TABLE documentation_articles
  ADD COLUMN IF NOT EXISTS product TEXT;

ALTER TABLE documentation_articles
  DROP CONSTRAINT IF EXISTS documentation_articles_product_check;

ALTER TABLE documentation_articles
  ADD CONSTRAINT documentation_articles_product_check
  CHECK (product IS NULL OR product IN ('vps', 'app_platform', 'hosting', 'compute'));

-- VPS-specific articles living in shared categories
UPDATE documentation_articles
SET product = 'vps'
WHERE product IS NULL
  AND slug IN ('creating-your-first-vps', 'web-console')
  AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'getting-started');

UPDATE documentation_articles
SET product = 'vps'
WHERE product IS NULL
  AND slug = 'ssh-keys'
  AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'account-management');

-- Egress billing applies to VPS and App Platform compute products only
UPDATE documentation_articles
SET product = 'compute'
WHERE product IS NULL
  AND slug IN ('egress-credits', 'egress-usage-monitoring')
  AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'billing-payments');

-- Rewrite the three shared articles whose bodies enumerate products, so they
-- read correctly for any combination of enabled products.
UPDATE documentation_articles
SET content = '<h2>Welcome to the platform</h2>
<p>The platform is a modern cloud hosting service built for developers, businesses, and teams. This documentation covers everything you need to get started with the services available on your account.</p>

<h3>Platform Overview</h3>
<ul>
<li><strong>Services</strong> — The catalog of hosting and compute services offered on the platform; browse the documentation categories to see what is currently available</li>
<li><strong>Billing</strong> — Transparent prepaid billing with wallet, invoices, and PayPal integration</li>
<li><strong>Organizations</strong> — Team collaboration with role-based access and shared resources</li>
<li><strong>API</strong> — Full REST API for programmatic control of every aspect of your account</li>
</ul>

<h3>Quick Start Checklist</h3>
<ol>
<li>Create your account at the registration page</li>
<li>Verify your email address</li>
<li>Add funds to your wallet in Billing</li>
<li>Order the service you need from its page in the portal</li>
<li>Follow the service''s guide in the documentation categories below</li>
</ol>

<h3>Need Help?</h3>
<p>If you run into any issues, check the <strong>FAQ</strong> or open a <strong>support ticket</strong> from the Support page. Our team is available to assist you.</p>',
  updated_at = NOW()
WHERE slug = 'welcome'
  AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'getting-started');

UPDATE documentation_articles
SET content = '<h2>Understanding Your Bill</h2>
<p>Your bill covers the services you use, drawn from your prepaid wallet balance.</p>
<h3>Service Charges</h3>
<ul>
<li>Subscriptions are billed monthly in advance from your wallet balance</li>
<li>Usage-based services are billed hourly, up to the monthly cap</li>
<li>Add-ons such as backups are itemized separately</li>
</ul>
<h3>Invoices</h3>
<ul>
<li>Generated monthly for each billing period</li>
<li>Available in <strong>Billing → Invoices</strong></li>
<li>Downloadable as PDF</li>
</ul>
<h3>Payment Methods</h3>
<p>We accept PayPal for payments. Add funds in <strong>Billing → Add Funds</strong>.</p>',
  updated_at = NOW()
WHERE slug = 'understanding-your-bill'
  AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'billing-payments');

UPDATE documentation_articles
SET content = '<h2>Billing Overview</h2>
<p>The platform uses a transparent, prepaid billing model — you add funds to your wallet and charges deduct as you use the services available on your account.</p>

<h3>How Billing Works</h3>
<ul>
<li><strong>Wallet System</strong> — Add funds to your wallet via PayPal; charges deduct automatically</li>
<li><strong>Subscriptions</strong> — Monthly services are billed in advance, with cancel-at-period-end where applicable</li>
<li><strong>Usage Billing</strong> — Metered services are billed hourly, up to the monthly cap</li>
<li><strong>Invoices</strong> — Monthly invoices generated automatically for all charges</li>
</ul>

<h3>Wallet</h3>
<p>Your wallet is the central balance for all charges:</p>
<ul>
<li>Add funds via PayPal (minimum amount applies)</li>
<li>Service charges deduct automatically</li>
<li>View transaction history for all deposits and charges</li>
<li>Low-balance alerts are sent by email</li>
</ul>

<h3>Invoices</h3>
<p>Monthly invoices include:</p>
<ul>
<li>Itemized service charges</li>
<li>Wallet deposits and deductions</li>
<li>PDF download available</li>
</ul>

<h3>Payment Methods</h3>
<p>The platform accepts PayPal for all payments. You choose your PayPal account during checkout when you add funds to your wallet — open <strong>Billing</strong> and click <strong>Add Funds</strong>.</p>

<h3>Refunds</h3>
<p>Refund requests can be submitted through support tickets. Refund eligibility depends on the circumstances and is evaluated on a case-by-case basis.</p>',
  updated_at = NOW()
WHERE slug = 'billing-overview'
  AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'billing-payments');

-- Scrub incidental VPS/egress wording from otherwise product-agnostic articles.
-- REPLACE() is a no-op when the source string is absent, so these are safe
-- to re-run and never touch admin-customized variants.

UPDATE documentation_articles SET content = REPLACE(content,
  '<li>VPS events (creation, deletion, status changes)</li>',
  '<li>Service events (creation, deletion, status changes)</li>'),
  updated_at = NOW()
WHERE slug = 'user-settings';

UPDATE documentation_articles SET content = REPLACE(content,
  'All VPS instances, organizations you own, and associated data will be permanently removed.',
  'All services, organizations you own, and associated data will be permanently removed.'),
  updated_at = NOW()
WHERE slug = 'user-settings';

UPDATE documentation_articles SET content = REPLACE(content,
  'Organizations let teams share VPS instances, billing, and resources with role-based access control.',
  'Organizations let teams share services, billing, and resources with role-based access control.'),
  updated_at = NOW()
WHERE slug = 'organizations';

UPDATE documentation_articles SET content = REPLACE(content,
  '<thead><tr><th>Role</th><th>VPS</th><th>Billing</th>',
  '<thead><tr><th>Role</th><th>Services</th><th>Billing</th>'),
  updated_at = NOW()
WHERE slug = 'organizations';

UPDATE documentation_articles SET content = REPLACE(content,
  '<strong>Charge</strong> — Automatic deduction for VPS usage',
  '<strong>Charge</strong> — Automatic deduction for service usage'),
  updated_at = NOW()
WHERE slug = 'payments';

UPDATE documentation_articles SET content = REPLACE(content,
  '<strong>Egress</strong> — Network transfer credit purchases',
  '<strong>Credits</strong> — Prepaid credit pack purchases'),
  updated_at = NOW()
WHERE slug = 'payments';

UPDATE documentation_articles SET content = REPLACE(content,
  'Associated resource (VPS ID, invoice ID, etc.)',
  'Associated resource (service ID, invoice ID, etc.)'),
  updated_at = NOW()
WHERE slug = 'payments';

UPDATE documentation_articles SET content = REPLACE(content,
  'curl {{PLATFORM_URL}}/api/vps',
  'curl {{PLATFORM_URL}}/api/documentation/categories'),
  updated_at = NOW()
WHERE slug IN ('authentication', 'api-keys');

UPDATE documentation_articles SET content = REPLACE(content,
  '<tr><td>VPS</td><td>Create, boot, shutdown, reboot, delete, rebuild</td></tr>',
  '<tr><td>Services</td><td>Create, boot, shutdown, reboot, delete, rebuild</td></tr>'),
  updated_at = NOW()
WHERE slug = 'activity-notifications';

UPDATE documentation_articles SET content = REPLACE(content,
  '<li><strong>VPS</strong> — Optionally link a specific VPS instance to the ticket</li>',
  '<li><strong>Service</strong> — Optionally link a specific service instance to the ticket</li>'),
  updated_at = NOW()
WHERE slug = 'submitting-support-ticket';

UPDATE documentation_articles SET content = REPLACE(content,
  '<h3>Linking a VPS</h3>',
  '<h3>Linking a Service</h3>'),
  updated_at = NOW()
WHERE slug = 'submitting-support-ticket';

UPDATE documentation_articles SET content = REPLACE(content,
  'When you link a VPS to your ticket, the system automatically captures the VPS label and IP address at the time of submission.',
  'When you link a service to your ticket, the system automatically captures its label and address at the time of submission.'),
  updated_at = NOW()
WHERE slug = 'submitting-support-ticket';

UPDATE documentation_articles SET content = REPLACE(content,
  'Whether the issue affects multiple VPS instances or just one',
  'Whether the issue affects multiple services or just one'),
  updated_at = NOW()
WHERE slug = 'escalation-response-times';
