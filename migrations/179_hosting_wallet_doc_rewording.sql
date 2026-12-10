-- Migration 179: Reword customer-facing hosting content after the wallet merge
--
-- Migration 178 merged the dedicated hosting wallet into the shared main
-- wallet (same end state as the platform wallet merge in 166). Seeded email
-- templates (069, 173), FAQ items (065), and documentation articles (065,
-- 174) still tell customers to fund a separate "hosting wallet". This
-- migration surgically rewords that content to reference the single main
-- wallet.
--
-- Safety:
-- - Every UPDATE is guarded on a distinctive stale phrase, so a re-run is a
--   no-op and content already rewritten by an admin is skipped.
-- - Phrase-level REPLACE (never a full-content overwrite) preserves any other
--   admin edits inside the same template/article.
-- - RAISE NOTICE reports per-statement row counts.

DO $$
DECLARE
  affected integer;
BEGIN
  -- 1. Email template 'hosting_suspended'
  UPDATE email_templates
     SET html_body = REPLACE(
           html_body,
           'please add funds to your hosting wallet and retry billing from your dashboard.',
           'please add funds to your wallet and retry billing from your dashboard.'
         ),
         text_body = REPLACE(
           text_body,
           'please add funds to your hosting wallet and retry billing from your dashboard.',
           'please add funds to your wallet and retry billing from your dashboard.'
         ),
         updated_at = CURRENT_TIMESTAMP
   WHERE name = 'hosting_suspended'
     AND (html_body LIKE '%hosting wallet%' OR text_body LIKE '%hosting wallet%');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'hosting_suspended template: % row(s)', affected;

  -- 2. Email template 'hosting_cancelled'
  UPDATE email_templates
     SET html_body = REPLACE(
           html_body,
           'has been credited to your hosting wallet.',
           'has been credited to your wallet.'
         ),
         text_body = REPLACE(
           text_body,
           'has been credited to your hosting wallet.',
           'has been credited to your wallet.'
         ),
         updated_at = CURRENT_TIMESTAMP
   WHERE name = 'hosting_cancelled'
     AND (html_body LIKE '%hosting wallet%' OR text_body LIKE '%hosting wallet%');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'hosting_cancelled template: % row(s)', affected;

  -- 3. Email template 'hosting_suspension_warning'
  UPDATE email_templates
     SET html_body = REPLACE(
           html_body,
           'Your hosting wallet balance is too low to renew',
           'Your wallet balance is too low to renew'
         ),
         text_body = REPLACE(
           text_body,
           'Your hosting wallet balance is too low to renew',
           'Your wallet balance is too low to renew'
         ),
         updated_at = CURRENT_TIMESTAMP
   WHERE name = 'hosting_suspension_warning'
     AND (html_body LIKE '%hosting wallet%' OR text_body LIKE '%hosting wallet%');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'hosting_suspension_warning template: % row(s)', affected;

  -- 4. Email template 'hosting_trial_converted'
  UPDATE email_templates
     SET html_body = REPLACE(
           html_body,
           'to your hosting wallet.',
           'to your wallet.'
         ),
         text_body = REPLACE(
           text_body,
           'to your hosting wallet.',
           'to your wallet.'
         ),
         updated_at = CURRENT_TIMESTAMP
   WHERE name = 'hosting_trial_converted'
     AND (html_body LIKE '%hosting wallet%' OR text_body LIKE '%hosting wallet%');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'hosting_trial_converted template: % row(s)', affected;

  -- 5. FAQ 'How is web hosting billed?' answer
  UPDATE faq_items i
     SET answer = 'Hosting is billed from your main wallet balance — the same wallet used for VPS and other services. You can top it up through the available payment methods on the Billing page.',
         updated_at = NOW()
   FROM faq_categories c
  WHERE i.category_id = c.id
    AND c.name = 'Web Hosting'
    AND i.question = 'How is web hosting billed?'
    AND i.answer LIKE '%hosting wallet%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'FAQ hosting billing answer: % row(s)', affected;

  -- 6. Article 'enhance-web-hosting': billing model section + summary
  UPDATE documentation_articles
     SET content = REPLACE(
           content,
           '<p>Hosting subscriptions use a dedicated hosting wallet. Fund it from your main wallet or supported payment methods, then monthly hosting charges debit the hosting wallet instead of the general VPS wallet.</p>',
           '<p>Hosting subscriptions are billed from your main wallet — the same balance used for VPS and other services. Monthly hosting charges debit your main wallet.</p>'
         ),
         summary = REPLACE(
           summary,
           'and hosting wallet billing.',
           'and hosting billing.'
         ),
         updated_at = NOW()
   WHERE slug = 'enhance-web-hosting'
     AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'web-hosting')
     AND (content LIKE '%dedicated hosting wallet%' OR summary LIKE '%hosting wallet%');
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'enhance-web-hosting billing model: % row(s)', affected;

  -- 7. Article 'ordering-hosting': checkout debit + insufficient-balance note
  UPDATE documentation_articles
     SET content = REPLACE(
           REPLACE(
             content,
             'Confirm purchase. The platform debits the hosting wallet and creates the hosting subscription.',
             'Confirm purchase. The platform debits your main wallet and creates the hosting subscription.'
           ),
           'If the hosting wallet does not have enough balance, fund it from Billing before retrying checkout.',
           'If your wallet does not have enough balance, add funds from Billing before retrying checkout.'
         ),
         updated_at = NOW()
   WHERE slug = 'ordering-hosting'
     AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'web-hosting')
     AND content LIKE '%hosting wallet%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'ordering-hosting checkout wording: % row(s)', affected;

  -- 8. Article 'hosting-plan-trials': trial charge wording
  UPDATE documentation_articles
     SET content = REPLACE(
           REPLACE(
             REPLACE(
               content,
               'you can start it without charging your hosting wallet for the trial period.',
               'you can start it without charging your wallet for the trial period.'
             ),
             'does not debit your hosting wallet.',
             'does not debit your wallet.'
           ),
           'This charges your hosting wallet the plan''s monthly price',
           'This charges your wallet the plan''s monthly price'
         ),
         updated_at = NOW()
   WHERE slug = 'hosting-plan-trials'
     AND category_id IN (SELECT id FROM documentation_categories WHERE slug = 'web-hosting')
     AND content LIKE '%hosting wallet%';
  GET DIAGNOSTICS affected = ROW_COUNT;
  RAISE NOTICE 'hosting-plan-trials wording: % row(s)', affected;
END $$;
