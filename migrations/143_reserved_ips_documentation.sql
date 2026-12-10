-- Migration 143: Customer-facing Reserved Public IPv4 docs + FAQ
--
-- Reserved IPs shipped in migrations 138–142 (pricing, inventory, hourly
-- billing, create-time primary IPv4, claiming status) and the /reserved-ips
-- portal, but were not yet in the public /docs knowledge base or FAQ that
-- the support chat searches. This adds one VPS Guide article, FAQ items,
-- and surgical cross-links in existing getting-started / billing articles.
--
-- Copy is provider-neutral (matches the repo convention enforced by
-- migrations 046/039 and the providerDisplay helper). The {{COMPANY_NAME}}
-- token is resolved client-side by renderDocHtml()
-- (src/pages/docs/lib/docsContent.ts) from the live BRAND_NAME constant.
-- Do not hardcode dollar amounts — the live rate is shown on /reserved-ips.

-- ═══════════════════════════════════════════════════════════════════════
-- VPS GUIDE: Reserved Public IPv4
-- ═══════════════════════════════════════════════════════════════════════

INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Reserved Public IPv4', 'reserved-ips',
'<h2>What is a reserved IP?</h2>
<p>A reserved IP is a <strong>static public IPv4</strong> address that your organization holds independently of any one VPS. Use it when you need a dedicated IPv4 that stays the same across server rebuilds, or when you want to hold an address before the VPS that will use it exists.</p>
<p>Reserved IPs are an hourly add-on, not a VPS plan. The live rate is always shown on the <a href="/reserved-ips">Reserved IPs</a> page.</p>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Important:</strong> A reserved address can be used as the <strong>primary public IPv4 only when you create a new VPS</strong> in the same region. You cannot attach a reserved IP to a VPS that is already running.
</div>

<h2>How to reserve an address</h2>
<ol>
  <li>Open <strong>Reserved IPs</strong> in the sidebar (<a href="/reserved-ips">/reserved-ips</a>).</li>
  <li>Click <strong>Reserve IP</strong>.</li>
  <li>Choose an enabled region. Only regions your provider has enabled for reservations appear in the list.</li>
  <li>Confirm. {{COMPANY_NAME}} checks that your wallet can cover the first hour, then holds the address.</li>
</ol>
<p>The page shows how many addresses you hold, how many are still available for a new VPS, and the current hourly and monthly rate.</p>

<h3>Wallet and sales availability</h3>
<ul>
  <li><strong>First hour upfront</strong> — reservation is rejected if the organization wallet cannot cover the first hour of the hold.</li>
  <li><strong>Sales can be paused</strong> — if reserved IP purchases are disabled, you cannot reserve new addresses. Existing holds continue to bill until you release them.</li>
</ul>

<h2>Use a reserved IP when creating a VPS</h2>
<ol>
  <li>Start <strong>Create VPS</strong> as usual. See <a href="/docs/getting-started/creating-your-first-vps">Creating Your First VPS</a>.</li>
  <li>Select the <strong>same region</strong> as the reserved address.</li>
  <li>On the configuration step, open the <strong>Public IPv4</strong> picker.</li>
  <li>Choose the reserved address, or keep <strong>Automatic (ephemeral)</strong> for a regular assigned IP.</li>
</ol>
<p>Only unused reserved IPs in that region appear in the picker. If the list is empty, reserve an address first, then create the VPS.</p>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Note:</strong> Reserved IPs are not attached onto existing instances after create. If you need that address on a server that already exists, create a new VPS in the same region and select the reserved IP there.
</div>

<h2>Billing</h2>
<p>Reserved IPs are billed from the organization wallet on the same hourly model as other add-ons:</p>
<ul>
  <li><strong>Hourly while held</strong> — you are charged for every hour the reservation is active, whether or not a VPS currently uses the address.</li>
  <li><strong>Rate</strong> — customer monthly rate is base plus markup; hourly is that monthly amount divided by 730. Always read the live numbers on <a href="/reserved-ips">Reserved IPs</a>. Do not rely on remembered or third-party prices.</li>
  <li><strong>First hour at reserve</strong> — the first hour is charged when you reserve, then hourly thereafter.</li>
  <li><strong>Independent of the VPS</strong> — deleting or stopping a VPS does not pause reserved IP billing.</li>
</ul>
<p>For the rest of wallet and invoice behavior, see <a href="/docs/billing-payments/billing-overview">Billing Overview</a>.</p>

<h2>After you delete a VPS</h2>
<p>Deleting the VPS that used a reserved IP <strong>does not release the reservation</strong>. The address stays in your inventory, billing continues, and it becomes available again for a later create in the same region.</p>

<h2>Release a reserved IP</h2>
<ol>
  <li>Open <a href="/reserved-ips">Reserved IPs</a>.</li>
  <li>Release the address you no longer need.</li>
</ol>
<p>You cannot release an address while it is linked to a VPS. Delete or finish that instance first (the reservation is kept on VPS delete), then release from the Reserved IPs page to stop billing.</p>

<h2>Reverse DNS</h2>
<p>A reserved public IPv4 is still a public IPv4. You can set reverse DNS on it from the VPS networking controls after the address is in use as the instance primary IP. See <a href="/docs/vps-guide/rdns-configuration">rDNS Configuration</a>.</p>

<h2>Common questions</h2>
<table>
<thead><tr><th>Question</th><th>Answer</th></tr></thead>
<tbody>
<tr>
  <td>Is this a VPS plan?</td>
  <td>No. It is a separate hourly add-on: a static / dedicated public IPv4 you hold.</td>
</tr>
<tr>
  <td>Can I move a reserved IP onto a running VPS?</td>
  <td>No. Select it as primary public IPv4 only at create time, in the same region.</td>
</tr>
<tr>
  <td>Does billing stop when the VPS is deleted?</td>
  <td>No. The hold continues until you release the address from Reserved IPs.</td>
</tr>
<tr>
  <td>Why is my region missing?</td>
  <td>Reservations are limited to regions enabled for this product. Pick a region that appears in the Reserve IP dialog.</td>
</tr>
</tbody>
</table>',
'Hold a static public IPv4, use it as the primary address when creating a VPS in the same region, and pay hourly while the reservation is held.', 10, TRUE
FROM documentation_categories
WHERE slug = 'vps-guide'
ON CONFLICT DO NOTHING;

-- ═══════════════════════════════════════════════════════════════════════
-- FAQ: VPS Hosting
-- ═══════════════════════════════════════════════════════════════════════

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'What is a reserved IP?',
  'A reserved IP is a static public IPv4 address your organization holds independently of any one VPS. Reserve one from Reserved IPs in the sidebar, then select it as the primary public IPv4 when you create a new VPS in the same region. It is a dedicated IPv4 add-on, not a VPS plan. See the Reserved Public IPv4 guide in the docs.',
  5,
  TRUE
FROM faq_categories c
WHERE c.name = 'VPS Hosting'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'What is a reserved IP?'
  );

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'Can I attach a reserved IP to an existing VPS?',
  'No. A reserved IP can be used as the primary public IPv4 only when you create a new VPS in the same region as the reservation. You cannot attach or move a reserved address onto a VPS that is already running. If you need that address on a server, create a new VPS and choose the reserved IP in the Public IPv4 picker.',
  6,
  TRUE
FROM faq_categories c
WHERE c.name = 'VPS Hosting'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'Can I attach a reserved IP to an existing VPS?'
  );

-- ═══════════════════════════════════════════════════════════════════════
-- FAQ: Billing & Payments
-- ═══════════════════════════════════════════════════════════════════════

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'How is a reserved IP billed?',
  'Reserved IPs are billed hourly from your organization wallet for as long as you hold the address, whether or not a VPS is using it. The first hour is charged when you reserve. The live hourly and monthly rate is shown on the Reserved IPs page — we do not publish a fixed price in this FAQ because the catalog can change. You need enough wallet balance to cover the first hour to reserve a new address.',
  8,
  TRUE
FROM faq_categories c
WHERE c.name = 'Billing & Payments'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'How is a reserved IP billed?'
  );

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'What happens to my reserved IP if I delete the VPS?',
  'The reservation stays with your organization and billing continues. The address becomes available again so you can select it when creating another VPS in the same region. Billing stops only when you release the unused address from the Reserved IPs page. You cannot release an IP while it is still linked to a VPS.',
  9,
  TRUE
FROM faq_categories c
WHERE c.name = 'Billing & Payments'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'What happens to my reserved IP if I delete the VPS?'
  );

-- ═══════════════════════════════════════════════════════════════════════
-- Surgical updates: creating-your-first-vps (Step 5 Public IPv4)
-- Article bodies may use CRLF; needles are single-line so encoding is irrelevant.
-- ═══════════════════════════════════════════════════════════════════════

UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<li><strong>StackScript</strong> — Optionally apply a StackScript for automated setup</li>',
      '<li><strong>StackScript</strong> — Optionally apply a StackScript for automated setup</li>'
      || chr(13) || chr(10)
      || '<li><strong>Public IPv4</strong> — Keep automatic (ephemeral) assignment, or choose a reserved static address you already hold in the same region. Reserved IPs cannot be attached after the VPS is created. See <a href="/docs/vps-guide/reserved-ips">Reserved Public IPv4</a>.</li>'
    ),
    updated_at = NOW()
WHERE slug = 'creating-your-first-vps'
  AND content LIKE '%<li><strong>StackScript</strong> — Optionally apply a StackScript for automated setup</li>%'
  AND content NOT LIKE '%/docs/vps-guide/reserved-ips%';

-- ═══════════════════════════════════════════════════════════════════════
-- Surgical updates: billing-overview (How Billing Works)
-- ═══════════════════════════════════════════════════════════════════════

UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<li><strong>Hourly Billing</strong> — VPS plans are billed hourly, up to the monthly cap</li>',
      '<li><strong>Hourly Billing</strong> — VPS plans are billed hourly, up to the monthly cap</li>'
      || chr(13) || chr(10)
      || '<li><strong>Reserved IPs</strong> — Static public IPv4 addresses are billed hourly while you hold them, whether or not a VPS uses the address. See the live rate on <a href="/reserved-ips">Reserved IPs</a>.</li>'
    ),
    updated_at = NOW()
WHERE slug = 'billing-overview'
  AND content LIKE '%<li><strong>Hourly Billing</strong> — VPS plans are billed hourly, up to the monthly cap</li>%'
  AND content NOT LIKE '%Static public IPv4 addresses are billed hourly while you hold them%';
