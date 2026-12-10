-- Documentation article: how hosting plan trials work.
-- Appends a single article under the existing 'web-hosting' category.

INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Hosting Plan Trials', 'hosting-plan-trials',
'<h2>Hosting Plan Trials</h2>
<p>Some hosting plans offer a free trial. When a plan has a trial, you can start it without charging your hosting wallet for the trial period. Trial availability is set per plan by {{COMPANY_NAME}}, so not every plan will offer one.</p>

<h3>How trials work</h3>
<ul>
  <li><strong>Free for the trial period.</strong> Starting a trial creates your hosting subscription and website, but does not debit your hosting wallet. The trial length is shown on the plan as an <em>N-day trial</em> badge.</li>
  <li><strong>One trial per plan per organization.</strong> Each organization can start a free trial of a given plan once. A second checkout of the same plan is a normal paid purchase.</li>
  <li><strong>Stay active during the trial.</strong> The subscription stays active so you can use the hosting panel, manage your site, and try the features for the full trial period.</li>
</ul>

<h3>Before the trial ends</h3>
<p>You have two choices before the trial period ends:</p>
<ol>
  <li><strong>Pay to continue.</strong> Open the hosting subscription overview and choose <em>Pay to continue</em>. This charges your hosting wallet the plan''s monthly price and converts the trial into a paid subscription that renews monthly.</li>
  <li><strong>Cancel.</strong> Cancel the subscription from the hosting list at any time during the trial. No refund is issued because nothing was charged.</li>
</ol>

<h3>If you do nothing</h3>
<p>If the trial ends and you have not paid or cancelled, the subscription is cancelled automatically. The hosting website and subscription are removed on the platform side, and no charge is made. You can start a new paid plan anytime from the hosting store.</p>

<h3>Where to see your trial status</h3>
<ul>
  <li>The hosting list and subscription hero show a <em>Trial</em> badge and the trial end date while the trial is active.</li>
  <li>The subscription overview shows how many days are left and the <em>Pay to continue</em> action.</li>
</ul>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Note:</strong> Trials only apply to web hosting plans. VPS and App Platform do not offer trials. See <a href="/docs/web-hosting/ordering-hosting">Ordering Hosting</a> for the standard paid checkout flow.
</div>',
'How free hosting plan trials work: eligibility, paying to continue, cancelling, and automatic expiry.', 2, TRUE
FROM documentation_categories
WHERE slug = 'web-hosting'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();
