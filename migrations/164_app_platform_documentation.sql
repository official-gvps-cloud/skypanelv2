-- Migration 164: Customer-facing App Platform documentation, articles, FAQs, and cross-links
--
-- App Platform is the third product surface next to VPS and Enhance web hosting.
-- Customers provision dedicated private Docker hosts (Linode instances) paid monthly
-- prepaid from a separate platform_wallets balance.
--
-- This migration adds:
-- 1. documentation_categories row: 'app-platform'
-- 2. 7 documentation_articles rows under 'app-platform'
-- 3. faq_categories row 'App Platform' + 5 faq_items rows
-- 4. Surgical cross-links in existing 'billing-overview' article
--
-- Follows repo conventions:
-- - Provider-neutral wording ("your instance", "the underlying infrastructure")
-- - {{COMPANY_NAME}} placeholder resolved at render time by renderDocHtml()
-- - Idempotent ON CONFLICT / WHERE NOT EXISTS guards

-- ═══════════════════════════════════════════════════════════════════════
-- 1. DOCUMENTATION CATEGORY: App Platform
-- ═══════════════════════════════════════════════════════════════════════

INSERT INTO documentation_categories (name, description, slug, icon, display_order, is_active)
VALUES (
  'App Platform',
  'Dedicated private Docker app servers, Git deploys, one-click store applications, custom domains, and automated SSL',
  'app-platform',
  'Container',
  7,
  TRUE
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  icon = EXCLUDED.icon,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- ═══════════════════════════════════════════════════════════════════════
-- 2. DOCUMENTATION ARTICLES (7 articles under 'app-platform')
-- ═══════════════════════════════════════════════════════════════════════

-- Article 1: Overview & Architecture
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'App Platform Overview & Architecture', 'overview',
'<h2>What is App Platform?</h2>
<p>App Platform is a dedicated container hosting environment. When you launch an App Server, {{COMPANY_NAME}} provisions a private virtual machine running Docker and Caddy, connected back to the control plane via a lightweight, secure outbound agent.</p>
<p>Unlike shared container hosting, you get an entire dedicated virtual machine with isolated CPU, RAM, and disk resources. You can run multiple web applications, databases, automation tools, or microservices on a single server without shared tenant contention.</p>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Key Differences from VPS:</strong> App Platform servers are managed specifically for container workloads. They include an automated reverse proxy with Let''s Encrypt SSL, live streaming deployment logs, integrated web terminal access into containers, and one-click application installs.
</div>

<h2>Architecture & Components</h2>
<ul>
  <li><strong>Dedicated Docker Host</strong> — Every server runs Docker Engine on modern Linux. Containers run with loopback port isolation so internal databases and sidecars are never exposed directly to the public internet.</li>
  <li><strong>Automated Reverse Proxy (Caddy)</strong> — Caddy runs on ports 80 and 443, automatically acquiring and renewing Let''s Encrypt TLS/SSL certificates for your free platform subdomains and custom domains.</li>
  <li><strong>Host Agent (Outbound WSS)</strong> — A custom background agent communicates out to {{COMPANY_NAME}} over secure WebSockets. It orchestrates deployments, streams build and runtime logs, executes health checks, and manages container lifecycles.</li>
  <li><strong>Storage & Persistence</strong> — Store template apps use persistent host bind mounts (<code>./data/&lt;app&gt;</code>) so your databases, uploads, and application state persist cleanly across restarts, container updates, and server reboots.</li>
</ul>

<h2>Key Product Rules</h2>
<ul>
  <li><strong>Docker-Native</strong> — Deploy applications via Git repositories containing a <code>Dockerfile</code> or <code>docker-compose.yml</code>, pre-built Docker container image references, or the curated App Store.</li>
  <li><strong>Monthly Prepaid Billing</strong> — App Platform servers are paid monthly prepaid from a dedicated Platform Wallet balance. See <a href="/docs/app-platform/billing-and-lifecycle">Billing &amp; Lifecycle</a> for details.</li>
  <li><strong>Cancel at Period End</strong> — Server cancellations take effect at the conclusion of the paid billing cycle without refunds or mid-period proration.</li>
</ul>',
'Introduction to App Platform, dedicated Docker host architecture, Caddy reverse proxy, and host agent.', 0, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Article 2: Creating & Sizing an App Server
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Creating & Sizing an App Server', 'creating-app-servers',
'<h2>Creating an App Server</h2>
<p>To deploy applications, you first create a dedicated App Server. Launching a new host is completed through the 5-step wizard at <a href="/app-platform/new">/app-platform/new</a>.</p>

<ol>
  <li><strong>Plan Selection</strong> — Choose a server size based on the CPU, RAM, and SSD storage requirements of your planned applications.</li>
  <li><strong>Region</strong> — Select a data center location closest to your users for minimal latency.</li>
  <li><strong>Networking &amp; Add-ons</strong> — Optionally choose an existing held static public IPv4 from your <a href="/reserved-ips">Reserved IPs</a> inventory, or accept an automatic ephemeral public IPv4. You can also toggle automatic daily backups.</li>
  <li><strong>Access &amp; Security</strong> — Provide a secure root password (minimum 8 characters with uppercase, lowercase, and numeric digits) and optionally attach your organization''s saved SSH public keys.</li>
  <li><strong>Review &amp; Purchase</strong> — Review the monthly summary and confirm. {{COMPANY_NAME}} checks your Platform Wallet balance, creates the initial cycle, and provisions the server.</li>
</ol>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Tip:</strong> You do not need to choose a hostname during creation. Once provisioned, your server is automatically assigned a canonical fully qualified domain name based on its public IP address.
</div>

<h2>Sizing Guidelines</h2>
<table>
  <thead>
    <tr><th>Server Size</th><th>Recommended Workloads</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>1 GB – 2 GB RAM</strong></td>
      <td>Lightweight single apps: Ghost blog, Plausible analytics, Umami, small Nginx static sites, or microservices.</td>
    </tr>
    <tr>
      <td><strong>4 GB – 8 GB RAM</strong></td>
      <td>Medium workloads: WordPress with MySQL, n8n automation, Directus / Strapi headless CMS, Uptime Kuma, Nextcloud.</td>
    </tr>
    <tr>
      <td><strong>16 GB+ RAM</strong></td>
      <td>Heavy &amp; multi-app workloads: Multiple production stacks, Metabase / Immich, GitLab / Gitea, Mattermost, large Postgres databases.</td>
    </tr>
  </tbody>
</table>

<h2>First Boot Process</h2>
<p>When provisioning starts, the server passes through <em>Provisioning</em> and <em>Installing</em> stages. The host agent configures Docker, sets up Caddy, provisions swap memory on smaller plans, and registers securely with {{COMPANY_NAME}}. Once the agent sends its first healthy heartbeat, the status becomes <strong>Ready</strong> and you can begin deploying apps.</p>',
'Step-by-step guide to launching App Servers, selecting hardware plans, regions, root passwords, and reserved IPs.', 1, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Article 3: Deploying Applications
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Deploying Applications', 'deploying-applications',
'<h2>Application Deployment Methods</h2>
<p>App Platform supports three flexible methods for deploying applications to your ready servers:</p>

<h3>1. One-Click App Store</h3>
<p>Browse a curated catalog of ~40 production-ready open source applications by clicking <strong>Install an app</strong> on your server overview or opening <code>/app-platform/store?serverId=&lt;id&gt;</code>.</p>
<ul>
  <li><strong>Categories</strong> — Web &amp; CMS (WordPress, Ghost), Databases (PostgreSQL, Redis), Automation (n8n, Typebot), Analytics &amp; Monitoring (Plausible, Umami, Grafana, Uptime Kuma), Dev Tools &amp; Utilities (Gitea, Portainer, Stirling PDF), Storage &amp; Communication (Nextcloud, MinIO, Mattermost).</li>
  <li><strong>Auto-Generated Secrets</strong> — Database passwords, encryption keys, and session tokens are generated automatically and securely configured in the application environment.</li>
  <li><strong>Derived URLs</strong> — Configuration variables requiring public hostnames (such as <code>BASE_URL</code> or <code>WEBAPP_URL</code>) are computed automatically from the primary app domain.</li>
</ul>

<h3>2. Git Repositories</h3>
<p>Deploy custom applications directly from GitHub:</p>
<ol>
  <li>Connect your organization''s GitHub account or organization via the GitHub App card on the server Overview or Settings tab.</li>
  <li>Click <strong>New App</strong> &rarr; <strong>Git Repository</strong>.</li>
  <li>Select your repository and target branch.</li>
  <li>Choose whether to build using a repository <code>Dockerfile</code> or a multi-container <code>docker-compose.yml</code>.</li>
  <li>Set any required environment variables.</li>
</ol>
<p>When you push new commits to your target branch, GitHub webhooks notify {{COMPANY_NAME}} to automatically trigger a new deployment build and reload.</p>

<h3>3. Custom Docker Images</h3>
<p>Deploy any public container image or private registry image reference (e.g. <code>ghcr.io/org/repo:tag</code> or <code>redis:7-alpine</code>). Specify the target port your web service listens on, and Caddy will route external traffic directly to the container.</p>

<h2>Deployments, Logs &amp; Rollbacks</h2>
<ul>
  <li><strong>Live Streaming Logs</strong> — Watch builds in real time over Server-Sent Events (SSE). The slide-over drawer shows git cloning, docker image building, and container startup.</li>
  <li><strong>Deterministic Rollbacks</strong> — If a new deployment fails or introduces an issue, navigate to the <strong>Deployments</strong> tab of your app and click <strong>Rollback</strong> on any previous successful deployment to immediately restore that exact image or commit.</li>
  <li><strong>Cancellation</strong> — You can cancel queued deployments before execution begins directly from the Deployments list.</li>
</ul>',
'How to deploy applications using the one-click template store, GitHub repositories, and Docker images.', 2, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Article 4: Custom Domains & SSL
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Custom Domains & SSL', 'custom-domains-ssl',
'<h2>Default Platform Domains</h2>
<p>Every application you deploy is immediately assigned a free, secure platform subdomain in the format:</p>
<pre><code>https://&lt;app-slug&gt;.&lt;hyphenated-server-ip&gt;.&lt;domain-zone&gt;</code></pre>
<p>This hostname is immediately live with a valid Let''s Encrypt certificate as soon as the deployment finishes, allowing you to test and verify your application without waiting for custom DNS configuration.</p>

<h2>Adding a Custom Domain</h2>
<p>To point your own brand or domain (e.g. <code>app.yourdomain.com</code> or <code>example.com</code>) to an application:</p>
<ol>
  <li>Navigate to your App Server &rarr; <strong>Domains</strong> tab (or the Domains tab within the App Detail page).</li>
  <li>Enter your desired fully qualified domain name and click <strong>Add Domain</strong>.</li>
  <li>Configure your DNS records at your domain registrar or DNS provider:
    <ul>
      <li><strong>For Subdomains (e.g. app.yourdomain.com):</strong> Add a <strong>CNAME</strong> record pointing to your server''s canonical platform hostname.</li>
      <li><strong>For Apex Domains (e.g. yourdomain.com):</strong> Add an <strong>A</strong> record pointing to your server''s public IPv4 address, and an <strong>AAAA</strong> record pointing to your server''s public IPv6 address.</li>
    </ul>
  </li>
  <li>Click <strong>Verify DNS</strong>. Once verified, {{COMPANY_NAME}} instructs Caddy on the server to provision an SSL certificate.</li>
</ol>

<div class="border rounded-lg p-4 bg-muted my-4">
<strong>Verification &amp; Polling:</strong> DNS verification runs automatically on add and sweeps every 5 minutes for pending domains. You can also trigger an instant verification check. Once DNS points to the server, Let''s Encrypt certificates are acquired within 30–60 seconds.
</div>

<h2>Domain Features &amp; Options</h2>
<ul>
  <li><strong>Primary Domain</strong> — Designate a specific custom domain as primary. Derived URLs in your application environment will automatically update to use this address.</li>
  <li><strong>WWW &amp; Apex Redirects</strong> — Toggle automatic 301 redirection between <code>www.example.com</code> and <code>example.com</code> with a single click.</li>
  <li><strong>HTTP Basic Authentication</strong> — Protect staging environments or internal tools with a username and password gate enforced at the reverse proxy layer before requests reach your container.</li>
  <li><strong>Dual-Stack IPv4 &amp; IPv6</strong> — Domains with AAAA records are fully supported with Let''s Encrypt HTTP-01 verification over both IPv4 and IPv6.</li>
</ul>',
'Configuring custom domains, DNS records (CNAME/A/AAAA), automated Let''s Encrypt SSL, basic auth, and redirects.', 3, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Article 5: Managing & Operating App Servers
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Managing & Operating App Servers', 'managing-app-servers',
'<h2>Server Controls &amp; Lifecycle</h2>
<p>You have full operational control over your App Servers from the server overview and settings pages:</p>
<ul>
  <li><strong>Power Actions</strong> — <em>Power On</em>, <em>Power Off (Shutdown)</em>, and <em>Reboot</em> are available from the action toolbar. Note that powering off a server does not cancel the monthly subscription or delete data.</li>
  <li><strong>Real-Time Metrics</strong> — Monitor CPU utilization, RAM usage, storage consumption, and active container counts updated continuously via agent heartbeats.</li>
  <li><strong>Live Host Logs</strong> — Stream real-time system logs over Server-Sent Events from the <strong>Logs</strong> tab, including Caddy access/error logs, Docker daemon events, and host agent activity.</li>
</ul>

<h2>Accessing Your Containers &amp; Host</h2>
<p>App Platform provides two distinct access mechanisms for different administration tasks:</p>
<ul>
  <li><strong>App Web Terminal (PTY)</strong> — Open an interactive browser shell inside any running application container (under App Detail &rarr; <strong>Terminal</strong>). Ideal for running Artisan commands, database migrations, npm scripts, or inspecting application files.</li>
  <li><strong>Root SSH Recovery</strong> — Connect directly to the underlying Linux host as <code>root</code> using your browser SSH console or any standard SSH client. Used for low-level host diagnostics, Docker daemon inspection, or system recovery.</li>
</ul>

<h2>Environment Variables &amp; Secrets</h2>
<p>Manage application configuration through the <strong>Environment</strong> tab:</p>
<ul>
  <li>Bulk import and export standard <code>.env</code> file formats.</li>
  <li>Values are encrypted securely at rest in the database.</li>
  <li>Choose whether updating variables should trigger an immediate redeploy or save for the next deployment.</li>
</ul>

<h2>Scheduled Tasks (Cron Jobs)</h2>
<p>Add background cron schedules to any application from the <strong>Scheduled Tasks</strong> tab. Define standard cron expressions (e.g. <code>0 * * * *</code> for hourly) and the command to execute inside the container (such as <code>php artisan schedule:run</code>). The host agent synchronizes these schedules directly into the host cron system.</p>

<h2>Host Maintenance &amp; Docker Pruning</h2>
<p>From the <strong>Images</strong> and <strong>Settings</strong> tabs on your server, you can:</p>
<ul>
  <li>View all downloaded Docker container images and their disk footprints.</li>
  <li>Pull updated container images by tag or reference.</li>
  <li>Run <strong>Prune Docker System</strong> to safely reclaim disk space by purging unused dangling images, stopped containers, and build cache.</li>
  <li>Trigger an OS security update or reinstall the host agent if diagnostics indicate connectivity issues.</li>
</ul>',
'Operating App Servers: power controls, container terminal vs host SSH, environment variables, cron jobs, and maintenance.', 4, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Article 6: Billing, Upgrades & Backups
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'Billing, Upgrades & Backups', 'billing-and-lifecycle',
'<h2>Billing Model</h2>
<p>App Platform uses a <strong>monthly prepaid subscription model</strong> billed from a dedicated <strong>Platform Wallet</strong>:</p>
<ul>
  <li><strong>Separate Wallet</strong> — Your Platform Wallet is distinct from your hourly VPS wallet. You can fund your Platform Wallet directly via PayPal or transfer funds between wallets on the <a href="/billing">Billing</a> page.</li>
  <li><strong>Creation Charge</strong> — The full monthly plan price (plus any selected add-ons like automated backups) is debited from your Platform Wallet when the server is created.</li>
  <li><strong>Automatic Monthly Renewal</strong> — At the end of each billing period, the platform automatically debits the monthly renewal fee. If your balance is insufficient, you will receive an email notification and renewal retry grace period before the host is suspended.</li>
</ul>

<h2>Cancellation Policy</h2>
<p>App Platform operates on a <strong>cancel-at-period-end</strong> policy:</p>
<ul>
  <li>When you cancel a server, it remains fully active and operational until the end of your prepaid period.</li>
  <li>There are no partial refunds or proration credits upon cancellation.</li>
  <li>At the period end, the server, its applications, and its Cloud Firewall are permanently decommissioned.</li>
</ul>

<h2>Changing Plans (Upgrades &amp; Downgrades)</h2>
<p>You can resize your server to a different hardware tier at any time from <strong>Settings &rarr; Change Plan</strong>:</p>
<ul>
  <li><strong>Upgrades (Larger Plan)</strong> — Upgrades take effect immediately. The Platform Wallet is debited for the prorated difference for the remainder of the current billing period, and the underlying instance is resized.</li>
  <li><strong>Downgrades (Smaller Plan)</strong> — Downgrades are scheduled to take effect at the start of your next billing cycle with no immediate charge. The new lower rate will bill on renewal.</li>
</ul>

<h2>Automated Backups</h2>
<p>You can enable automated infrastructure backups at creation or anytime from the <strong>Backups</strong> tab:</p>
<ul>
  <li><strong>Daily Snapshots</strong> — Full disk snapshot images taken automatically in a configurable daily time window.</li>
  <li><strong>Manual Snapshots</strong> — Create an on-demand snapshot before making major application or database changes.</li>
  <li><strong>One-Click Restore</strong> — Roll back your entire host state to any stored snapshot point.</li>
  <li><strong>Prorated Add-on</strong> — Enabling backups mid-cycle charges the prorated add-on cost for the remaining period days.</li>
</ul>

<h2>Block Storage Volumes</h2>
<p>You can attach high-performance block storage volumes to your App Server under the <strong>Volumes</strong> tab for expandable storage. Note that attached volumes are billed hourly from your main VPS wallet, matching standard volume pricing.</p>',
'App Platform monthly prepaid billing, wallet funding, cancel-at-period-end policy, plan resizing, and backups.', 5, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Article 7: Troubleshooting & FAQs
INSERT INTO documentation_articles (category_id, title, slug, content, summary, display_order, is_active)
SELECT id, 'App Platform Troubleshooting & FAQs', 'troubleshooting',
'<h2>Common Issues &amp; Solutions</h2>

<table>
  <thead>
    <tr><th>Symptom</th><th>Likely Cause</th><th>Recommended Action</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>Server stuck in "Installing"</strong></td>
      <td>Initial software bootstrap or package download is taking longer than expected.</td>
      <td>Wait 5–10 minutes. If the agent does not connect after 15 minutes, an automated watchdog will flag the server and offer a <em>Reinstall Agent</em> action under Settings.</td>
    </tr>
    <tr>
      <td><strong>Agent Offline / Degraded</strong></td>
      <td>Host agent stopped or network connectivity interrupted.</td>
      <td>Navigate to <strong>Settings &rarr; Reinstall Agent</strong>. The platform will connect via SSH to restart the <code>gvpscloud-agent</code> service.</td>
    </tr>
    <tr>
      <td><strong>SSL Certificate Pending or Error</strong></td>
      <td>DNS records have not propagated or do not resolve to this server''s IP.</td>
      <td>Ensure your CNAME or A records point to the server''s canonical hostname or IP. Allow DNS propagation to finish and click <em>Verify DNS</em> on the Domains tab.</td>
    </tr>
    <tr>
      <td><strong>Deploy Failed: Container Exited</strong></td>
      <td>Missing required environment variable or application startup crash.</td>
      <td>Open the deployment drawer to inspect the build and container logs. Check that all required <code>.env</code> variables are provided.</td>
    </tr>
    <tr>
      <td><strong>Application 502 Bad Gateway</strong></td>
      <td>Web process inside container is not listening on the declared port.</td>
      <td>Check the app''s <strong>Settings</strong> tab to verify the configured Web Port matches the port your web framework listens on (e.g. 3000, 8080, 80).</td>
    </tr>
    <tr>
      <td><strong>Out of Memory (OOM)</strong></td>
      <td>Application exceeded available RAM on the server plan.</td>
      <td>Review host memory metrics on the Overview tab. Upgrade to a larger plan under Settings, or configure container memory limits.</td>
    </tr>
  </tbody>
</table>

<h2>Frequently Asked Questions</h2>

<h3>Can I host multiple applications on one server?</h3>
<p>Yes. As long as your server has sufficient CPU, RAM, and disk space, you can deploy multiple Git repositories, custom Docker images, and one-click store applications side-by-side. Caddy routes traffic by hostname to the appropriate container.</p>

<h3>Can I use my own Docker Compose file?</h3>
<p>Yes. When creating an app from a Git repository, you can specify a <code>docker-compose.yml</code> file in your repository. The platform parses the declared services and configures reverse proxy routing for the designated web service.</p>

<h3>Are internal database ports exposed publicly?</h3>
<p>No. By default, database containers and sidecars run inside Docker''s internal network and publish only on <code>127.0.0.1</code>. Only the declared web service is reachable through Caddy on ports 80 and 443.</p>',
'Resolving common App Platform issues: agent connectivity, SSL verification, deploy errors, 502s, and memory limits.', 6, TRUE
FROM documentation_categories WHERE slug = 'app-platform'
ON CONFLICT (category_id, slug) DO UPDATE SET
  title = EXCLUDED.title,
  content = EXCLUDED.content,
  summary = EXCLUDED.summary,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- ═══════════════════════════════════════════════════════════════════════
-- 3. FAQ ITEMS (App Platform category and Q&As)
-- ═══════════════════════════════════════════════════════════════════════

INSERT INTO faq_categories (name, description, display_order, is_active)
VALUES ('App Platform', 'Dedicated Docker container servers, Git deployments, and app store questions', 6, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'What is App Platform and how does it work?',
  'App Platform provides dedicated private Docker servers managed directly from your dashboard. You can deploy one-click store applications (like WordPress, n8n, Ghost, and PostgreSQL), custom Git repositories with automatic webhook deployments, or custom Docker images. Every server includes automated Caddy reverse proxying with free Let''s Encrypt SSL certificates.',
  0,
  TRUE
FROM faq_categories c
WHERE c.name = 'App Platform'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'What is App Platform and how does it work?'
  );

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'How is App Platform billed?',
  'App Platform servers are billed monthly prepaid from a dedicated Platform Wallet balance. When you create or renew a server, the monthly plan fee is deducted upfront. You can top up your Platform Wallet via PayPal or transfer funds from your main wallet on the Billing page. Cancellations take effect at the end of the paid billing period.',
  1,
  TRUE
FROM faq_categories c
WHERE c.name = 'App Platform'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'How is App Platform billed?'
  );

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'Can I point custom domains to my App Platform apps?',
  'Yes. Every app receives a free platform subdomain, and you can attach unlimited custom domains. Point a CNAME record to your server''s platform hostname (or A/AAAA records for apex domains) and verify the domain in your dashboard. Caddy will automatically acquire and renew Let''s Encrypt SSL certificates.',
  2,
  TRUE
FROM faq_categories c
WHERE c.name = 'App Platform'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'Can I point custom domains to my App Platform apps?'
  );

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'Can I attach reserved IPs or block storage volumes to App Platform servers?',
  'Yes. You can select an existing static public IPv4 address from your Reserved IPs inventory when creating a new App Server. You can also attach high-performance block storage volumes for extra persistent disk storage from the server''s Volumes tab.',
  3,
  TRUE
FROM faq_categories c
WHERE c.name = 'App Platform'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'Can I attach reserved IPs or block storage volumes to App Platform servers?'
  );

INSERT INTO faq_items (category_id, question, answer, display_order, is_active)
SELECT
  c.id,
  'Can I deploy from private GitHub repositories?',
  'Yes. Connect your GitHub account or organization through our official GitHub App integration on your server Overview or Settings tab. Once connected, you can deploy private repositories with branch tracking and automated deployments on git push.',
  4,
  TRUE
FROM faq_categories c
WHERE c.name = 'App Platform'
  AND NOT EXISTS (
    SELECT 1 FROM faq_items i WHERE i.category_id = c.id AND i.question = 'Can I deploy from private GitHub repositories?'
  );

-- ═══════════════════════════════════════════════════════════════════════
-- 4. SURGICAL CROSS-LINKS IN EXISTING ARTICLES
-- ═══════════════════════════════════════════════════════════════════════

-- Update billing-overview to mention App Platform monthly prepaid wallet
UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<li><strong>Reserved IPs</strong> — Static public IPv4 addresses are billed hourly while you hold them, whether or not a VPS uses the address. See the live rate on <a href="/reserved-ips">Reserved IPs</a>.</li>',
      '<li><strong>Reserved IPs</strong> — Static public IPv4 addresses are billed hourly while you hold them, whether or not a VPS uses the address. See the live rate on <a href="/reserved-ips">Reserved IPs</a>.</li>'
      || chr(13) || chr(10)
      || '<li><strong>App Platform</strong> — Dedicated Docker app servers are billed monthly prepaid from a separate Platform Wallet balance. See <a href="/docs/app-platform/billing-and-lifecycle">App Platform Billing</a>.</li>'
    ),
    updated_at = NOW()
WHERE slug = 'billing-overview'
  AND content LIKE '%<li><strong>Reserved IPs</strong> — Static public IPv4 addresses are billed hourly while you hold them%'
  AND content NOT LIKE '%/docs/app-platform/billing-and-lifecycle%';
