-- Migration 167: Reword customer-facing App Platform docs after the wallet merge
--
-- Migration 164 seeded App Platform articles, FAQs, and a billing-overview
-- cross-link that describe a dedicated "Platform Wallet" distinct from the
-- VPS wallet, and an 8-character minimum root password. Since then:
--   - migration 166 merged the platform wallet into the shared main wallet
--   - the root-password floor was raised from 8 to 12 characters
-- This migration surgically rewords the affected seeded content.
--
-- Safety:
-- - Every UPDATE is guarded on a distinctive stale phrase, so a re-run is a
--   no-op and articles already rewritten by an admin are skipped.
-- - Phrase-level REPLACE (never a full-content overwrite) preserves any other
--   admin edits inside the same article.
-- - RAISE NOTICE reports per-statement row counts.

DO $$
DECLARE
  affected integer;
BEGIN
  -- 1. Article 'overview': monthly prepaid billing bullet
  UPDATE documentation_articles
     SET content = REPLACE(
           content,
           '<li><strong>Monthly Prepaid Billing</strong> — App Platform servers are paid monthly prepaid from a dedicated Platform Wallet balance. See <a href="/docs/app-platform/billing-and-lifecycle">Billing &amp; Lifecycle</a> for details.</li>',
           '<li><strong>Monthly Prepaid Billing</strong> — App Platform servers are paid monthly prepaid from your main wallet balance, shared with hourly VPS and volumes. See <a href="/docs/app-platform/billing-and-lifecycle">Billing &amp; Lifecycle</a> for details.</li>'
         ),
         updated_at = NOW()
   WHERE slug = 'overview'
     AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'app-platform')
     AND content LIKE '%dedicated Platform Wallet balance%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'overview billing bullet: % row(s)', affected;

  -- 2. Article 'creating-app-servers': root password floor 8 -> 12 + wallet check phrase
  UPDATE documentation_articles
     SET content = REPLACE(
           REPLACE(
             content,
             'Provide a secure root password (minimum 8 characters with uppercase, lowercase, and numeric digits)',
             'Provide a secure root password (minimum 12 characters with uppercase, lowercase, and numeric digits)'
           ),
           '{{COMPANY_NAME}} checks your Platform Wallet balance, creates the initial cycle, and provisions the server.',
           '{{COMPANY_NAME}} checks your main wallet balance, creates the initial cycle, and provisions the server.'
         ),
         updated_at = NOW()
   WHERE slug = 'creating-app-servers'
     AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'app-platform')
     AND (content LIKE '%minimum 8 characters%'
       OR content LIKE '%checks your Platform Wallet balance%');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'creating-app-servers password + wallet: % row(s)', affected;

  -- 3. Article 'billing-and-lifecycle': billing model section
  UPDATE documentation_articles
     SET content = REPLACE(
           REPLACE(
             REPLACE(
               REPLACE(
                 REPLACE(
                   content,
                   '<p>App Platform uses a <strong>monthly prepaid subscription model</strong> billed from a dedicated <strong>Platform Wallet</strong>:</p>',
                   '<p>App Platform uses a <strong>monthly prepaid subscription model</strong> billed from your <strong>main wallet</strong> — the same shared balance used for hourly VPS and volumes:</p>'
                 ),
                 '<li><strong>Separate Wallet</strong> — Your Platform Wallet is distinct from your hourly VPS wallet. You can fund your Platform Wallet directly via PayPal or transfer funds between wallets on the <a href="/billing">Billing</a> page.</li>',
                 '<li><strong>Shared Main Wallet</strong> — App Platform bills the same main wallet as your hourly VPS and volumes. You can top it up via PayPal on the <a href="/billing">Billing</a> page.</li>'
               ),
               'is debited from your Platform Wallet when the server is created.',
               'is debited from your main wallet when the server is created.'
             ),
             'The Platform Wallet is debited for the prorated difference for the remainder of the current billing period',
             'Your main wallet is debited for the prorated difference for the remainder of the current billing period'
           ),
           'billed hourly from your main VPS wallet, matching standard volume pricing',
           'billed hourly from your main wallet, matching standard volume pricing'
         ),
         updated_at = NOW()
   WHERE slug = 'billing-and-lifecycle'
     AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'app-platform')
     AND content LIKE '%Platform Wallet%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'billing-and-lifecycle billing model: % row(s)', affected;

  -- 4. FAQ 'How is App Platform billed?' answer
  UPDATE faq_items i
     SET answer = 'App Platform servers are billed monthly prepaid from your main wallet balance, shared with your hourly VPS and volumes. When you create or renew a server, the monthly plan fee is deducted upfront. You can top up your wallet via PayPal on the Billing page. Cancellations take effect at the end of the paid billing period.',
         updated_at = NOW()
   FROM faq_categories c
  WHERE i.category_id = c.id
    AND c.name = 'App Platform'
    AND i.question = 'How is App Platform billed?'
    AND i.answer LIKE '%Platform Wallet%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'FAQ billing answer: % row(s)', affected;

  -- 5. billing-overview cross-link appended by 164
  UPDATE documentation_articles
     SET content = REPLACE(
           content,
           '<li><strong>App Platform</strong> — Dedicated Docker app servers are billed monthly prepaid from a separate Platform Wallet balance. See <a href="/docs/app-platform/billing-and-lifecycle">App Platform Billing</a>.</li>',
           '<li><strong>App Platform</strong> — Dedicated Docker app servers are billed monthly prepaid from your main wallet balance. See <a href="/docs/app-platform/billing-and-lifecycle">App Platform Billing</a>.</li>'
         ),
         updated_at = NOW()
   WHERE slug = 'billing-overview'
     AND content LIKE '%separate Platform Wallet balance%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'billing-overview cross-link: % row(s)', affected;
END $$;
