-- Migration 170: Seed App Platform positioning blog post
--
-- Forward-only and idempotent: every INSERT is guarded so re-running (or
-- deploying to an environment that already has the post) is a no-op.
-- Note: blog content is rendered as-is by renderBlogHtml() (DOMPurify only);
-- unlike docs articles it does NOT resolve {{COMPANY_NAME}} tokens, so the
-- brand name is written literally here.

-- 1. Ensure a "Product" category exists.
INSERT INTO blog_categories (name, slug, description, display_order)
VALUES ('Product', 'product', 'Product deep-dives and how GVPS Cloud works', 1)
ON CONFLICT (slug) DO NOTHING;

-- 2. Ensure the tags exist.
INSERT INTO blog_tags (name, slug) VALUES
  ('App Platform', 'app-platform'),
  ('Docker', 'docker'),
  ('PaaS', 'paas'),
  ('Root Access', 'root-access')
ON CONFLICT (slug) DO NOTHING;

-- 3. Insert the post (no-op if the slug+year already exists).
INSERT INTO blog_posts (
    title, slug, content, excerpt,
    category_id, status, author_id,
    meta_title, meta_description,
    published_year, published_at
)
SELECT
    'Your Docker Apps Should Live on a Server You Control',
    'your-docker-apps-should-live-on-a-server-you-control',
    $body$
<p>Most Docker app platforms sell you a slot, not a server. You push a repo, they run a container on infrastructure you will never see, and the day something breaks you open a ticket. There is no root. There is no SSH to the host. There is no firewall you actually own. You are a tenant on someone else's box.</p>

<p>That model is fine if you want a black box. It is a poor fit if you want to run real software — n8n, WordPress, a database, a private Git server — and still be able to reach the machine when things go wrong. GVPS App Platform is the other answer: a dedicated Docker VM that belongs to your organization, with root access, in the same console as your VPS and hosting.</p>

<h2>The control problem</h2>

<p>Typical PaaS is designed so you never touch the host. That is the product. The provider owns the kernel, the network, the disk, and the recovery path. You get a dashboard, a git hook, and a status page. When a deploy hangs, when a volume fills up, when you need to inspect Docker itself, you wait.</p>

<p>The missing pieces show up the first time you try to operate like an adult:</p>

<ul>
  <li><strong>No root SSH.</strong> You cannot log into the Linux host. Recovery is a support queue or a redeploy-and-hope.</li>
  <li><strong>No host firewall you manage.</strong> Inbound rules live in a shared abstraction. You do not see the box they apply to.</li>
  <li><strong>No real visibility.</strong> You see app logs the platform chose to show you. You do not see the machine running the stack.</li>
  <li><strong>No room for sidecars they did not anticipate.</strong> If it is not on their menu, it is not your server.</li>
</ul>

<p>We built App Platform because that trade-off is unnecessary. You can have a deploy button <em>and</em> a server you control.</p>

<h2>What GVPS App Platform actually is</h2>

<p>App Platform is a dedicated private Docker VM for your organization — isolated CPU, RAM, and disk, not a slice of a shared pool. It is not hourly VPS metering and it is not shared container hosting. It is your box, billed monthly, sitting next to VPS and managed web hosting in SkyPanel.</p>

<p>First boot is intentionally boring. The host comes up with Docker, Caddy, and a lightweight agent that dials out to the GVPS Cloud control plane. We do not auto-install a marketplace app on day one. You get a blank Docker host. Then you put apps on it.</p>

<p>That last part matters. A lot of platforms hide the server because they do not give you one. We hide the busywork — TLS, compose wiring, the store — and leave the machine in your hands.</p>

<h2>Root SSH, and a terminal inside the app</h2>

<p>Every App Platform server has full root access to the Linux host. You set the root password when you create the server. You can add your organization's SSH keys. You can open a browser SSH session from the dashboard, or use your own client. Same class of access as a GVPS Cloud VPS.</p>

<p>Day to day, most people do not need the host. They need the app. So we also give you an in-browser terminal inside a running container — the usual path into n8n, WordPress, Ghost, and the rest of the store. SSH is for recovery: Docker or Caddy broke, the disk is full, you need to see the machine. The app terminal is for work.</p>

<p>Changing Docker or Caddy by hand can break apps. That is the point of owning the box. You can. You should know when not to.</p>

<h2>Deploy however you want</h2>

<p>We did not invent a new packaging format. If you can run it with Docker, you can run it here.</p>

<ul>
  <li><strong>GitHub App deploys.</strong> Connect the GitHub App once. Push a Dockerfile or a compose file and we deploy. No customer personal access token stored in the panel.</li>
  <li><strong>Image pull.</strong> Point at a container reference you already trust and run it on the host.</li>
  <li><strong>One-click store.</strong> After the server is ready, install from a curated catalog of about forty compose apps — WordPress, Ghost, n8n, Nextcloud, Gitea, Postgres, Uptime Kuma, and more. Secrets are generated for you. Public URLs are derived from the hostname. Databases stay on the private compose network, not exposed to the internet.</li>
</ul>

<p>It is Docker-only. We do not guess your stack with buildpacks. That is a feature: the thing that runs in production is the thing you wrote a Dockerfile for. If the plan has the CPU, RAM, and disk, you can run multiple apps side by side on the same server.</p>

<h2>Operate the box like infrastructure</h2>

<p>Because it is a real server, the rest of the console is infrastructure — not a PaaS garnish.</p>

<ul>
  <li><strong>Custom domains and automatic HTTPS.</strong> Every app gets a platform hostname. Point your own name with a CNAME (or A / AAAA), we verify it lands on this server, and Caddy provisions a certificate and redirects HTTP to HTTPS.</li>
  <li><strong>Cloud Firewalls.</strong> Inbound rules live on the server, in the same console you already use for VPS. SSH, HTTP, and HTTPS start open so the host can enroll and serve traffic.</li>
  <li><strong>Block storage.</strong> Attach, resize, or detach volumes on the host. They are billed hourly from your organization wallet — not bundled into the monthly App Platform plan.</li>
  <li><strong>Backups.</strong> Optional automated backups and manual snapshots, with restore when you need it.</li>
  <li><strong>Power you actually control.</strong> Power On, Power Off, and Reboot from Settings. Power Off is not cancel, and it does not stop the monthly charge. The period you paid for is still yours.</li>
</ul>

<p>Logs, deploys, domains, SSH, and settings sit next to your VPS and hosting. There is no extra panel to buy and no second login to remember.</p>

<h2>Billing that fits the rest of GVPS Cloud</h2>

<p>App Platform is monthly prepaid. Pick a plan, pay the month up front from your organization wallet — the same prepaid balance that funds hourly VPS, volumes, and the rest of the account — and the dedicated host is yours for the period.</p>

<p>Cancel whenever you want. The server stays live until the period ends. There is no mid-cycle refund and no proration back to the wallet after the host exists. That is the deal: you bought the month, you keep the box until the month is over.</p>

<p>Fund the wallet once. App Platform renewals and VPS metering draw from the same pool. One organization, one balance, three products that do not pretend to be each other.</p>

<h2>Come build on a server you own</h2>

<p>If you have been renting a container slot and calling it infrastructure, this is the upgrade. A dedicated Docker VM. Root when you need it. Git, images, or a store install when you do not. The same GVPS Cloud console you already use for VPS and hosting.</p>

<p><a href="/register">Create an account</a>, fund your wallet, and <a href="/platform">see App Platform</a>. We'll be here.</p>

<p style="margin-top:2.5rem;font-style:italic;color:var(--muted-foreground, #6b7280);">— The GVPS Cloud team</p>
$body$,
    'Most Docker app platforms give you a container slot, not a server. GVPS App Platform is a dedicated Docker VM with root SSH — in the same console as your VPS and hosting.',
    (SELECT id FROM blog_categories WHERE slug = 'product'),
    'published',
    NULL,
    'Your Docker Apps Should Live on a Server You Control | GVPS Cloud',
    'Most Docker app platforms rent you a slot on their box. GVPS App Platform gives you a dedicated Docker VM with root SSH, Git deploys, and one shared console.',
    2026,
    NOW()
ON CONFLICT (slug, published_year) DO NOTHING;

-- 4. Link the tags to the post (no-op if already linked).
INSERT INTO blog_post_tags (post_id, tag_id)
SELECT p.id, t.id
FROM blog_posts p
CROSS JOIN blog_tags t
WHERE p.slug = 'your-docker-apps-should-live-on-a-server-you-control'
  AND p.published_year = 2026
  AND t.slug IN ('app-platform', 'docker', 'paas', 'root-access')
ON CONFLICT DO NOTHING;
