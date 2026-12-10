-- Migration 117: Seed the GVPS Cloud launch announcement blog post
--
-- Forward-only and idempotent: every INSERT is guarded so re-running (or
-- deploying to an environment that already has the post) is a no-op.
-- Note: blog content is rendered as-is by renderBlogHtml() (DOMPurify only);
-- unlike docs articles it does NOT resolve {{COMPANY_NAME}} tokens, so the
-- brand name is written literally here.

-- 1. Ensure an "Announcements" category exists.
INSERT INTO blog_categories (name, slug, description, display_order)
VALUES ('Announcements', 'announcements', 'Company news and product announcements', 0)
ON CONFLICT (slug) DO NOTHING;

-- 2. Ensure the tags exist.
INSERT INTO blog_tags (name, slug) VALUES
  ('Launch', 'launch'),
  ('VPS', 'vps'),
  ('Web Hosting', 'web-hosting'),
  ('Enhance', 'enhance'),
  ('Hourly Billing', 'hourly-billing')
ON CONFLICT (slug) DO NOTHING;

-- 3. Insert the launch post (no-op if the slug+year already exists).
INSERT INTO blog_posts (
    title, slug, content, excerpt,
    category_id, status, author_id,
    meta_title, meta_description,
    published_year, published_at
)
SELECT
    'GVPS Cloud Is Live: One Console for VPS and Web Hosting, Done Right',
    'gvps-cloud-is-live',
    $body$
<p>Today was supposed to be rehearsal. GVPS Cloud was scheduled to go live on August 1st, 2026 — but the pieces fell into place faster than we planned, and we decided there was no good reason to make people wait. So we opened the doors a day early. You're looking at it.</p>

<p>This is the post I've wanted to write since we started building: what GVPS Cloud actually is, why we built it, and why we think it's a better answer than the conventional VPS providers and the cPanel/Plesk hosting shops most people have learned to tolerate.</p>

<h2>The hosting market is stuck in two halves</h2>

<p>For most teams, hosting in 2026 still means choosing between two unsatisfying worlds.</p>

<p>On one side: <strong>conventional VPS providers.</strong> You file a provisioning ticket or wait through a sales call, get an invoice at the end of the month, and manage your servers through a panel that feels like it was designed a decade ago. Visibility is low. Billing is an estimate that arrives after the fact.</p>

<p>On the other: <strong>traditional shared hosting</strong> — cPanel, Plesk, and the rest. It works, but it's bolted together from paid add-ons: security as an upsell, backups billed separately, email and DNS living in their own little panels with their own little bills. You sign an annual contract, and half the tools feel older than the websites they run.</p>

<p>Neither one was built for how teams actually work today: small, fast, self-serve, and cost-conscious down to the hour.</p>

<h2>What we built instead</h2>

<p>GVPS Cloud is one console for both. High-performance virtual servers <em>and</em> managed web hosting live in the same dashboard, billed the same way, controlled by the same team.</p>

<p>We didn't buy an off-the-shelf control panel and reskin it. The platform — we call it SkyPanel — was built from scratch to do three things the incumbents don't:</p>

<ul>
  <li><strong>Unify everything.</strong> VPS, block storage, web hosting, mail, DNS, SSL, billing, and team access in one place.</li>
  <li><strong>Bill in real time.</strong> A prepaid wallet with honest hourly metering — you pay for what you use, and nothing you don't.</li>
  <li><strong>Stay transparent.</strong> Live usage in the dashboard, not a surprise invoice at the end of the month.</li>
</ul>

<h2>Why this beats a conventional VPS</h2>

<p>If you've ever provisioned a server the old way, you know the drill: open a ticket, wait hours or days, then negotiate the invoice. We flipped that entirely.</p>

<ul>
  <li><strong>Self-serve in about 45 seconds.</strong> Pick a region, pick a size, hit deploy. Full root access, no queue, no sales call. A typical instance is running before your coffee finishes brewing.</li>
  <li><strong>Full root, and a real terminal in your browser.</strong> Every VPS comes with complete root access. Our in-browser SSH console means you can shell into a box from any machine — no client setup, no keys to fumble with on a new laptop.</li>
  <li><strong>Hourly billing from a prepaid wallet.</strong> Fund your account once and we meter actual usage every hour. Spin a box up for a test, tear it down, and you've spent pennies. No contracts, no end-of-month surprises.</li>
  <li><strong>Block storage and transfer, billed the same way.</strong> Attach volumes and pay for egress as you go — with prepaid transfer credits so overage never sneaks up on you.</li>
  <li><strong>A growing network of global regions.</strong> Deploy close to your users without being locked to a single datacenter.</li>
</ul>

<h2>Why this beats cPanel and Plesk hosting</h2>

<p>The shared-hosting side is where the incumbents show their age hardest. Our managed web hosting is built on Enhance — a modern control layer — and it shows.</p>

<ul>
  <li><strong>Security is included, not upsold.</strong> Protection ships with our hosting. With cPanel, security is typically a line item.</li>
  <li><strong>One-click apps that actually install.</strong> WordPress, Joomla, and newer runtimes go in with a click — no manual LAMP stack, no fiddling with add-ons to get a site live.</li>
  <li><strong>Email, DNS, and SSL in the same panel.</strong> Mailboxes, DNS records, and certificates live right next to your sites and databases — not scattered across separate interfaces with separate bills.</li>
  <li><strong>Pro-grade controls, exposed.</strong> PHP version and extension management, an INI editor, ModSecurity, Redis, ionCube, nginx caching, webserver profiles, and a vhost editor — the tools power users reach for, without leaving the dashboard.</li>
  <li><strong>Wallet billing, not annual lock-in.</strong> Host on a clear monthly wallet balance, prorated and predictable. No 12-month contract to escape.</li>
</ul>

<h2>One bill, one team, one place</h2>

<p>The thing that ties it together is the wallet. One prepaid balance covers your VPS instances, your storage volumes, your network transfer, <em>and</em> your managed hosting. You see it meter in real time, per organization, and you can carve your account into separate team workspaces with their own roles and their own resources.</p>

<p>That last part matters more than it sounds. Most providers bill you as a single identity and let you sort out the mess. GVPS Cloud is organized around <strong>organizations</strong> — separate projects or clients, each with invited teammates and role-based permissions, each with its own clear cost line. It's how real teams work, modeled the right way.</p>

<h2>Built for trust, not just speed</h2>

<p>Fast and cheap mean nothing if the platform isn't safe, so we built security in from the first commit rather than bolting it on:</p>

<ul>
  <li><strong>99.9% uptime SLA</strong> on infrastructure we take seriously.</li>
  <li><strong>Hybrid abuse protection</strong> — a Network Shield that screens every request for proxies, VPNs, and Tor exits, plus fraud screening on signups and payments. It runs quietly in the background so legitimate users never notice it.</li>
  <li><strong>Real-time visibility</strong> via in-dashboard notifications and activity logs, so you always know what happened and when.</li>
  <li><strong>Humans on call, 24/7.</strong> When something goes wrong you reach people, not a queue.</li>
</ul>

<h2>Come build something</h2>

<p>We launched a day early because we were ready — and because we built GVPS Cloud for people who'd rather be deploying than waiting. Whether you need a root-access VPS you can shape any way you like, or managed web hosting that doesn't nickel-and-dime you for security, it's all live now.</p>

<p><a href="/register">Create an account</a>, fund your wallet, and spin up your first instance in under a minute. We'll be here.</p>

<p style="margin-top:2.5rem;font-style:italic;color:var(--muted-foreground, #6b7280);">— The GVPS Cloud team</p>
$body$,
    'We launched a day early. Here''s why GVPS Cloud isn''t just another VPS provider or cPanel alternative — it''s the hosting platform we always wished existed.',
    (SELECT id FROM blog_categories WHERE slug = 'announcements'),
    'published',
    NULL,
    'GVPS Cloud Is Live — VPS & Web Hosting, Beyond cPanel',
    'GVPS Cloud has launched: unified VPS and managed web hosting, hourly prepaid billing, full root access, and one-click apps — built on our SkyPanel platform.',
    2026,
    NOW()
ON CONFLICT (slug, published_year) DO NOTHING;

-- 4. Link the tags to the post (no-op if already linked).
INSERT INTO blog_post_tags (post_id, tag_id)
SELECT p.id, t.id
FROM blog_posts p
CROSS JOIN blog_tags t
WHERE p.slug = 'gvps-cloud-is-live'
  AND p.published_year = 2026
  AND t.slug IN ('launch', 'vps', 'web-hosting', 'enhance', 'hourly-billing')
ON CONFLICT DO NOTHING;
