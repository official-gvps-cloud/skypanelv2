# Core Features

Complete feature inventory for SkyPanelV2 — VPS management, web hosting, billing, organizations, security, real-time, admin, and UI/UX.

> **Back to**: [Docs index](README.md)

---

## VPS Management

- **Linode API Integration** — Direct provisioning via the `IProviderService` abstraction layer
- **Multi-Step Creation Wizard** — Provider → Plan → Region → OS/StackScript → SSH Keys → Backup config → Review
- **SSH Console** — Full browser-based terminal via WebSocket bridge + xterm.js with resize support
- **Instance Actions** — Boot, shutdown, reboot, delete with real-time status polling
- **VPS Rescue Mode** — Emergency recovery environment with serial console SSH access, optional password reset, disk slot configuration, and built-in recovery cheatsheet
- **Block Storage Volumes** — Provider-neutral volumes with create + attach, detach (portable), grow-only resize, and delete; billed hourly from creation to deletion (`/730` per-GB convention) via `VolumeBillingService`; managed from `/volumes` or per-instance via the VPS / App Platform Volumes tabs. Same-region App Platform servers are valid attach targets (billed on the VPS wallet; `platform_manage` on the platform routes)
- **Reserved IPs** — Reserve static public IPv4s in admin-enabled regions; select as primary public IPv4 when creating a VPS in the same region; billed hourly while held (`base + markup` / 730) via `ReservedIpBillingService`; Catalog pricing + `/reserved-ips` portal (see [`features/reserved-ips.md`](./features/reserved-ips.md))
- **Backup Management** — Configurable daily/weekly backups with admin-defined upcharge pricing
- **White-Label Categories** — Admin-defined category mappings for plan display names
- **StackScript Support** — Curated marketplace apps with user-defined field configuration

---

## App Platform (PaaS)

Dedicated Linode app servers sold as a separate monthly product. See [`features/app-platform.md`](./features/app-platform.md).

- **Dedicated private Linode per sale** — hidden from `/vps`, skipped by hourly VPS billing (`configuration.billingMode = platform_included`)
- **Monthly prepaid from the main wallet** — migration 166 merged `platform_wallets` into the shared main wallet; **no customer refund or proration** on cancel (cancel-at-period-end only)
- **Docker-only deploys** — git (Dockerfile/compose), image pulls, and the template store share one path. Nixpacks is not offered
- **GitHub App git deploys** — configured under **Admin → App Platform → Health** (`platform_settings` `github_app`; `.env` `GITHUB_APP_*` is seed/fallback). Installation tokens in the agent job payload; HMAC webhook auto-deploy on the selected branch
- **Platform hostnames from the admin rDNS zone** — `networking_config.rdns_base_domain` (**Admin → Networking** editor; Health is read-only; `.env` `RDNS_BASE_DOMAIN` is seed/fallback). Shape `{hyphenated-ipv4}.{zone}` (IPv4 PTR + matching SLAAC IPv6 PTR) plus optional customer custom domains (verify A/AAAA/CNAME before Caddy). Store apps that need a public URL derive it from the app hostname at deploy — customers type only the slug.
- **Custom agent** — outbound WSS `/api/platform/agent` with a device token; StackScript first-boot; systemd unit is hardcoded `gvpscloud-agent` (not env-driven); first-boot hello burns the enroll hash so bootstrap retries work, but a queued/running `agent.reinstall` / `agent.update` keeps the hash until `POST /enroll`. Offline reinstall SSHs bootstrap; the bridge pings every 20s and the agent reconnects with backoff.
- **Linode tagging** — `APP_PLATFORM_TAG` on new App Platform Linodes and firewalls (`VPS_TAG` stays for regular VPS). Does not name the agent unit
- **Template store** — server-scoped compose catalog at `/app-platform/store?serverId=` (~40 apps). Hidden until a customer installs onto a ready Docker host. Create is a blank agent server; install is explicit after `ready`. Admin templates use a multi-port list (`extra_ports`). RAM-gated, Docker servers only, generated secrets never typed by the customer. Competing panels (EasyPanel / Coolify / Dokploy / CapRover) are not offered.
- **Safe multi-service deploys** — declared ports publish on loopback; undeclared databases/sidecars stay off the host (`api/lib/platformCompose.ts`)
- **Linode Cloud Firewalls** — Org-scoped catalog at `/firewalls` via `/api/firewalls` (`organization_firewalls` registry). Customers create with label, inbound/outbound policies, optional rules, and optional multi-device attach (VPS + App Platform). Unattached firewalls are supported. VPS + App Platform share `customerFirewallService`. Not Linode firewall templates. Default inbound SSH/HTTP/HTTPS is a UI preset only; customers may remove and restore those rules
- **Per-app operations** — live SSE compose tail, Coolify-style **deployment logs** (live SSE while a deploy runs, persisted `log_text` after), an interactive terminal into the app container (`script` + `docker compose exec`), one-click rollback to any past successful deployment, CPU/memory limits, restart policy, and per-app cron scheduling. Deleting an app runs `compose down --rmi all --volumes`, removes `/var/lib/skypanel/apps/<appId>` (catalog data lives under `./data`), and deletes `/etc/cron.d/skypanel-<appId>` so the same slug can be reinstalled empty
- **Portal** — `/app-platform` list, blank create wizard, server-scoped store (`?serverId=`), server detail tabs (Overview, Applications, Deployments, Domains, Logs, SSH, Firewalls, Volumes, Images, Backups, Settings), and a per-app detail page (Overview, Environment, Deployments, Domains, Logs, Terminal, Scheduled tasks, Settings). Deployments rows and the log sheet offer **Cancel** while a deploy is still queued. `/organizations` lists/opens/creates App Platform servers like hosting
- **Power controls** — customer Power On / Power Off / Reboot on the server header and Settings. Power Off writes `stopped` (not `suspended`); the monthly period still bills. Billing-suspended hosts cannot be unsuspended by the customer
- **Block volumes** — same-region attach to App Platform servers via `/app-platform/:id/volumes` and `/volumes`. Hourly from the VPS wallet; destroy detaches first so billing does not follow a deleted host
- **Admin** — `/admin/compute/app-platform` in five tabs: Plans, Store (with built-in catalog sync + extra-ports editor), Fleet, Billing, Health (writable GitHub App + explainer; rDNS read-only; **Clear queued** drains waiting jobs). Product switch is Product Availability (`/admin/system/product-availability`), not this page

---

## Web Hosting & Fleet Management (Enhance Integration)

- **Managed Website Hosting** — Provisioning via the Enhance control panel API with lazy customer creation per organization
- **Plan Catalog Sync** — Admin-synced hosting plans with local commercial overrides (`price_monthly`, `is_active`, `service_type`)
- **Enhance Fleet Oversight** — Track real-time server health, role assignments (app, db, email, backup), and system metrics across the Enhance cluster via the admin dashboard.
- **OpenClaw AI Gateway** — OpenClaw via Enhance (install + devices API). Real-time Chat UI via WebSocket proxy (protocol v4, Ed25519 identity). Enhance 12.25.8+ always requires device pairing (token-only auth removed); the panel chat bridge auto-approves its own device, while CLI/other clients need manual Approve under OpenClaw → Devices.
- **Domain Lifecycle** — Primary domains, mapped domains, DNS zones, and forced SSL
- **Email Hosting** — Mailboxes, autoresponders, and client configuration retrieval
- **Database Hosting** — MySQL and PostgreSQL databases, users, privileges, and SQL execution
- **Application Hosting** — PHP (LSAPI), Node.js apps, and WordPress installations
- **Monthly Recurring Billing** — Automated wallet debit with remote suspension on insufficient balance
- **Plan Trials** — One free trial per plan per org (`trial_days`, `trial_eligible` on `GET /api/hosting/plans`); trials start with a $0 wallet — no debit until conversion. The store only requires wallet funds once the org's trial eligibility for the selected plan is used up, then funnels to `/billing`
- **Automatic Rollback** — Compensating wallet credit on provisioning failure
- **Durable Billing Cycles** — Each hosting billing event is persisted in `hosting_billing_cycles` with status tracking (pending/paid/failed/refunded/cancelled) and linked invoices
- **SSO Integration** — Single sign-on between SkyPanelV2 and the Enhance control panel for seamless customer access
- **Hosting Email Templates** — Lifecycle email templates: credentials, welcome, suspended, recovered, cancelled, renewal, suspension warning, admin action

---

## Billing & Payments

- **Prepaid Wallet System** — Organization-scoped wallets funded via PayRam (card or crypto checkout)
- **Automated Hourly Billing** — Cron scheduler runs every 60 minutes, deducting `(base_price + markup + backup_cost) / 730` per hour
- **Network Transfer Billing** — Tracks outbound transfer usage against pool quotas with overage cost projection
- **PayRam Integration** — Self-hosted processor (hosted checkout + signed webhook). Top-ups are always requested in USD; whatever coin/network (or card) the customer picks is settled by PayRam and the wallet is credited at the actual received USD (`filled_amount_in_usd`), so under/overpayment is handled by definition.
- **Display currency** — Catalog and portal prices can be shown in a chosen currency using cached ECB daily rates (Frankfurter). The picker on `/settings` (`#display-currency`) is an account preference stored in `users.preferences.displayCurrency` and restored from `/api/auth/me` on every login (localStorage is only a cache for anonymous pages). Wallets, invoices, hourly billing, and refunds stay USD; converted figures are presentation-only estimates.
- **Invoice Generation** — Automatic receipt creation linked to billing cycles (HTML/PDF via PDFKit). Admin invoice detail at `/admin/billing/invoices/:id` can edit line items, due dates, tax rate, discount, and payment history without replacing the prepaid wallet as the source of truth for hourly VPS billing.
- **Billing Summary & Analytics** — Real-time dashboard showing monthly spend, all-time spend, active VPS count, monthly estimate, and transfer usage
- **Disputes & Dunning** — Admin tools to track billing disputes and manage the dunning (collections) process
- **Organization Overrides** — Organization-level billing overrides for custom billing configurations, including `discount_percent`
- **Coupons & tax rules** — Admin-managed first-order promo codes (percent or fixed) and exclusive tax rates at wallet top-up, VPS create, hosting purchase, and App Platform purchase. Each system has a page-level kill switch; individual coupons/rules can also be disabled. Recurring hourly/monthly ticks keep catalog rates. Pricing order: org discount → coupon → exclusive tax. Wallet `SELECT … FOR UPDATE` stays first in debit transactions; coupon `uses_count` increments on the same client.
- **Low Balance Alerts** — Daily cron checks for wallets below $5 with active services
- **Hosting Billing** — Enhance hosting subscriptions debit the shared main wallet (migration 178 merged the former dedicated hosting wallet into it), with low-balance alerts and suspension warnings; first-trial-per-plan starts are free and never require wallet balance, while paid purchases with insufficient balance return `409 code:"insufficient_balance"` and redirect to `/billing`
- **App Platform Billing** — Monthly prepaid App Platform servers debit the shared main wallet (migration 166 merged the former dedicated platform wallet into it); cancel does not credit unused time
- **Egress Credit Refunds** — Customers can sell **unconsumed purchased** egress credits back to the main wallet (`maxRefundableUsd` uses purchase provenance; `admin_add` grants are not refundable as USD)

---

## Fraud Protection & Security Console

- **FraudLabsPro Integration** — Register + wallet payment screening (score, disposable email, defense-in-depth VPN/proxy/Tor). Protects free API quota by not screening every page view.
- **Configurable FLP Policies** — Thresholds via env (`FRAUDLABSPRO_REJECT_*`) and Security Controls → FraudLabsPro → Configuration
- **Registration Screening** — One FLP screen before account creation
- **Payment Screening** — One FLP screen when creating the PayRam top-up intent (`payment_mode=other`); webhook/polling credits reuse that recorded decision
- **Admin FraudLabsPro workspace** — Overview, paginated checks, IP decisions, and configuration with Allow / Block / Trust reviews that update enforcement
- **Persistent IP source-blocking** — FLP rejects write `fraud_ip_decisions` (`decision='blocked'`, `origin='fraudlabspro'`), enforced by `fraudGate.ts`. Trusted decisions bypass the gate and screening.
- **Account Block Page** — `/blocked` for FLP blocked IP decisions (`code: fraud_blocked`).
- **Staff-only ticket attachments** — Structural validation + MD5 for integrity; no cloud hash scan.

---

## Refunds

- **Structured Refund Records** — Linked via `original_transaction_id`, `original_billing_cycle_id`, hosting subscription / hosting billing cycle FKs, and `paypal_capture_id`
- **Provider Refunds** — Retired with the PayPal rail; refunds are wallet credits only (the `paypal_capture_id` column remains for historical rows)
- **Admin Refund Management** — Context preview, create, process (debit-first), and cancel from the admin dashboard
- **Hosting Prorated Refunds** — Hosting cancellation credits the main wallet via `createProratedHostingRefund`
- **VPS Delete Settle** — VPS deletion settles prepaid/outstanding charges via billing settle (no automatic provider refund); `createProratedVpsRefund` exists for future wiring but is not on the delete path today

---

## Notes System

- **Personal Notes** — User-scoped notes with kanban-style board (NotesBoard component)
- **Organization Notes** — Org-scoped notes visible to all members with appropriate permissions
- **Permission-Gated** — `notes_view` and `notes_manage` permissions control access
- **Rich Editing** — Support for note creation, editing, deletion, and board organization

---

## API Key Management & Active Rotation

- **User & Admin API Keys** — Generate, list, rotate, and delete API keys scoped to individual users or organizations (`src/components/admin/ApiKeysPanel.tsx`; user-facing management lives inline on the Settings page).
- **Active Key Rotation** — Rotate existing keys immediately via `POST /api/auth/api-keys/:id/rotate`, generating a new secret token while retaining key metadata, labels, and assigned scopes. See [API Key Rotation](features/api-key-rotation.md).
- **Hashed Storage** — Keys are stored as SHA-256 hashes; the plain text key is revealed only once upon creation or rotation.
- **Permission JSONB** — Granular permission sets controlling endpoint access.
- **Application-layer isolation** — Key list/create/delete/rotate handlers scope by owner `user_id` (PostgreSQL RLS is not used; removed in migration 089 for backup compatibility)
- **Bearer Auth & Cookie Fallback** — Programmatic Bearer token authentication, with the HttpOnly cookie as a fallback for browser sessions.
- **Compute is read-only for API keys** — GVPS does not permit reselling its Linode integration, so every non-GET under `/api/vps`, `/api/platform`, `/api/reserved-ips`, `/api/firewalls` (VPS **and** App Platform servers, volumes, disks, firewalls, reserved IPs — create, resize, power, rebuild, delete, …) returns `403 API_KEY_COMPUTE_MUTATION_DENIED` (`rejectApiKeyComputeMutations` in `api/routes/apiKeys/middleware.ts`, mounted globally). Applies to every key regardless of its permission JSONB (legacy empty-permission keys included). Reads, hosting (Enhance), billing, SSH keys, and support remain fully scriptable; dashboard sessions are unaffected. Affected endpoints are **omitted from the `/api-docs` reference** (the manifest's `client` + `dashboardOnly` flags filter `syncSectionsWithActiveRoutes`) and carry `x-dashboard-only` in the OpenAPI spec.
- **`/api-docs` is the customer programmable API** — same catalog for every role (admins are customers too). Hosting, billing, compute reads, SSH keys, support, organizations, and API keys. Admin, CMS, auth/session, and dashboard-only compute writes are omitted.
- **Rate Limiting** — API key requests count against the user's rate-limit quota via `smartRateLimit`.

---

## Documentation & Knowledge Base

- **Admin-Managed Articles** — Full CRUD for documentation articles organized by categories
- **Public Knowledge Base** — Customers browse articles at `/docs/:categorySlug/:articleSlug`
- **White-Label Content** — Documentation is seeded with branding and scrubbed of provider references
- **Rich Content** — Articles support formatted text, code blocks, and structured content

---

## Announcements

- **Platform Announcements** — Admin-created announcements displayed to all users
- **Banner Integration** — Active announcements shown via AnnouncementBanner at the top of the page
- **Dismissible** — Users can dismiss announcements; state persisted per user

---

## Status Monitoring

- **Better Stack Integration** — Uptime monitoring via Better Stack service
- **Public Status Page** — `/status` page showing service health and uptime
- **Real-Time Status** — Cached status data refreshed periodically

---

## Volume Pricing

- **Admin Volume Configuration** — Configure volume types, pricing tiers, and billing rules
- **Volume Billing Management** — Track volume usage and billing per organization

---

## Content Management

- **FAQ System** — Admin-managed FAQ categories and items displayed publicly
- **Contact Methods** — Configurable contact methods (free-form + email, phone, chat) with availability hours and display order
- **Category Mappings** — White-label plan category names for custom branding
- **GitHub Integration** — Optional GitHub token for update checking

---

## Blog & Content Publishing

- **Public Blog** — Blog listing page with category filtering and individual post pages at `/blog/:year/:slug`
- **Admin CMS** — Full blog post management with category and tag management via admin dashboard
- **Scheduled Publishing & Archiving** — Posts support scheduled publishing (future `published_at` dates) and archive status
- **Rich Editing** — TipTap-based rich text editor for post content with cover images and excerpts
- **SEO Support** — Meta title, meta description, and Open Graph image per post
- **Soft Delete** — Posts are soft-deleted with `deleted_at` timestamp, preserving URL integrity

---

## Support Ticket System

- **Ticket Lifecycle** — Create, view, reply, close, reopen, and archive tickets with status tracking (open/in_progress/resolved/closed)
- **Priority, Category, Departments, & SLA** — Tickets have priority levels (low/medium/high/urgent), categories, optional departments (`support_ticket_departments`), and SLA tracking (`due_by` column)
- **CSAT** — Closed tickets can be rated once (1–5 + optional comment) from the customer portal or a guest email link
- **Guest email-return** — Staff public replies include a capability URL (`/support/guest/:token`) so the requester can view/reply/CSAT without signing in
- **Staff-Only Attachments** — Admins may attach files of **any** type (any extension on the admin allowlist — PDFs, archives, logs, binaries); files are MD5-hashed for integrity/dedup. Client uploads remain disabled. (The BitNinja cloud hash scanner and `malware_scan_events` audit table were removed in migration 113.)
- **Admin Ticket Management** — Dedicated admin view with assignment to staff, internal (staff-only) replies, per-message copy/mark-private, escalation flags, and staff reply tracking
- **Admin Macros** — Quick-reply macros for efficient ticket resolution
- **Admin Departments** — `/admin/support/departments` CRUD for ticket queues
- **Inbox metrics** — Admin ticket list reports average first-response time for the current filter
- **Bulk Operations** — Admins can perform bulk status updates and bulk assignments
- **Role-Based Access** — Access controlled by `tickets_view`, `tickets_create`, and `tickets_manage` permissions
- **Hosting Context** — Tickets linked to hosting subscriptions capture domain and plan name snapshots at creation time
- **VPS Context** — Tickets can reference VPS instances for infrastructure support
- **Real-Time Updates** — New replies and status changes propagate via PG LISTEN/NOTIFY

---

## AI Support Chat

- **Z.AI-Powered Widget** — Floating chat widget answers product questions from docs/FAQ/pricing content and can escalate to a support ticket, backed by Z.AI GLM
- **Public Access** — Chat is usable by anonymous visitors (`optionalAuth`); authenticated users get organization context and ticket escalation
- **Streaming Responses** — Replies stream over SSE via `streamSupportChat`
- **Dual Hard/Runtime Gate** — "Hard gate" is presence of `ZAI_API_KEY` / `ZAI_API_URL` / `ZAI_MODEL`; runtime on/off toggle lives in the `platform_integrations` row (`slug='support_chat'`), flipped from Admin → Feature Toggles (`SupportChatToggleService`)
- **Session Cookie** — Anonymous chat sessions tracked via a dedicated `SUPPORT_CHAT_SESSION_COOKIE`, separate from the auth cookie
- **Escalation to Tickets** — `buildEscalateTicketPayload` converts a chat transcript into a support ticket, computing SLA due-by via the same `computeTicketDueBy` used by the manual ticket flow
- **Rate Limiting** — Dedicated chat and daily rate limiters (`supportChatRateLimiter`, `supportChatDailyRateLimiter`) separate from ticket mutation limits so chat SSE isn't throttled by ticket write limits
- **Admin Management** — `/api/admin/support-chat` for admin-side configuration and transcript review

---

## Platform Maintenance Mode

- **Maintenance Toggle** — Admin can enable/disable maintenance mode from the platform settings
- **Maintenance Code** — Optional bypass code allowing non-admin users to access the platform during maintenance
- **Page Guard** — `MaintenanceGuard` redirects non-admin users to `/maintenance` page; admins always bypass
- **Selective Access** — Blog, guest ticket email-return (`/support/guest/:token`), and login pages remain accessible during maintenance (with code)
- **Public API** — `/api/site-status` provides public maintenance status without authentication

---

## Organizations & Multi-Tenancy

- **Organization-Based Isolation** — All resources (VPS, App Platform, wallets, tickets, SSH keys, invoices) are scoped to organizations. Org VPS lists exclude `platform_included` App Platform Linodes. `/organizations` shows App Platform servers, wallet, and create/open when the product is enabled.
- **Custom Roles** — Admin-defined roles with granular JSONB permission sets
- **Email Invitations** — Token-based invitation flow with accept/decline endpoints
- **Member Management** — Owner, admin, member, and custom role hierarchy
- **Active Organization** — Users can switch between organizations they belong to

### Predefined Roles & Permissions

Nine predefined roles control access across 21 granular permissions. Orgs can also create custom roles via the role wizard.

| Permission | owner | admin | billing_manager | member | vps_manager | hosting_manager | platform_manager | support_agent | viewer |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `vps_view` | Y | Y | — | Y | Y | — | — | — | Y |
| `vps_create` | Y | Y | — | Y | Y | — | — | — | — |
| `vps_delete` | Y | Y | — | — | — | — | — | — | — |
| `vps_manage` | Y | Y | — | Y | Y | — | — | — | — |
| `notes_view` | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| `notes_manage` | Y | Y | — | Y | — | — | — | — | — |
| `ssh_keys_view` | Y | Y | — | Y | Y | Y | Y | — | — |
| `ssh_keys_manage` | Y | Y | — | — | Y | — | — | — | — |
| `tickets_view` | Y | Y | Y | Y | — | Y | Y | Y | Y |
| `tickets_create` | Y | Y | Y | Y | — | Y | Y | Y | — |
| `tickets_manage` | Y | Y | — | — | — | — | — | Y | — |
| `billing_view` | Y | Y | Y | Y | — | Y | Y | — | — |
| `billing_manage` | Y | Y | Y | — | — | — | — | — | — |
| `egress_view` | Y | Y | Y | Y | — | Y | Y | — | — |
| `egress_manage` | Y | Y | Y | — | — | — | — | — | — |
| `members_manage` | Y | Y | — | — | — | — | — | — | — |
| `settings_manage` | Y | Y | — | — | — | — | — | — | — |
| `hosting_view` | Y | Y | Y | Y | — | Y | — | Y | Y |
| `hosting_manage` | Y | Y | — | Y | — | Y | — | — | — |
| `platform_view` | Y | Y | Y | Y | — | — | Y | Y | Y |
| `platform_manage` | Y | Y | — | Y | — | — | Y | — | — |

| Role | Permissions | Purpose |
|---|---|---|
| `owner` | 21/21 | Full access to everything |
| `admin` | 21/21 | Full organization administration, including billing, egress, and members |
| `billing_manager` | 9/21 | Billing, invoices, hosting/App Platform visibility, egress credit management, and support ticket creation |
| `member` | 14/21 | General day-to-day operator — VPS + hosting + App Platform, no destructive ops |
| `vps_manager` | 6/21 | Linode VPS only — no hosting, no App Platform, no egress |
| `hosting_manager` | 8/21 | Enhance hosting only — no VPS |
| `platform_manager` | 8/21 | App Platform only — no VPS, no Enhance |
| `support_agent` | 6/21 | Support tickets + read-only hosting and App Platform context |
| `viewer` | 5/21 | Read-only across VPS, notes, tickets, hosting, App Platform |

---

## Authentication & Security

- **JWT Authentication** — Stateless tokens with configurable expiration (default: 24h; sliding via `/me` + `/refresh`)
- **Session Management** — Users view every signed-in device (browser, OS, IP, last-active) on Settings → Security → Sessions and remotely revoke **other** sessions; a "Log out all others" action is provided. Revocation rides a stable `jti` claim + the token blacklist so a revoked device is logged out on its next request (see [Session Management](features/session-management.md))
- **Two-Factor Authentication** — TOTP-based 2FA with QR code setup via `otplib`. Optional enforcement for customers and/or admins from Admin → Security → Access (defaults off; enrollment-only lock until the user sets up 2FA). PUT `/api/admin/security-parity` is not 2FA-exempt — enroll via setup/verify, then change policy.
- **Admin IP allowlist** — Optional post-auth lockdown for admin sessions. Empty list means no restriction. Current IP must be included when saving a non-empty list. WebSocket upgrades use the same trusted-proxy client IP as HTTP (`getClientIP`); untrusted `X-Forwarded-For` is ignored.
- **Panel DB backup** — Optional scheduled `pg_dump` (or operator command) configured from Admin → Security → Access. Remote databases are refused unless `PANEL_BACKUP_ALLOW_REMOTE=true`.
- **Password Reset** — Token-based email flow with expiration
- **Admin Impersonation** — Admins can act as any user for support purposes with visual banner indicator
- **AES-256 Encryption** — SSH credentials and provider API tokens encrypted at rest
- **Application-layer multi-tenant isolation** — Every resource query scoped by `organization_id` via `requireOrganization` / membership checks (PostgreSQL RLS intentionally disabled in migration 089; do not treat RLS as a live control)
- **Tiered Rate Limiting** — Configurable per-role limits (anonymous/authenticated/admin) with per-user, org, and API-key overrides. IP allow/block is `fraud_ip_decisions` via `fraudGate`, not rate-limit IP rules.

---

## Real-Time Features

- **PostgreSQL LISTEN/NOTIFY** — Database triggers fire notifications for user-relevant events, with heartbeat and reconnect guards for connection stability
- **Server-Sent Events (SSE)** — Push notifications to connected browser clients
- **WebSocket SSH Bridge** — Real-time bidirectional terminal I/O
- **Live Ticket Updates** — Real-time message delivery via PG notify channels per ticket/org
- **Discord Webhooks** — Admin-configured Discord destinations receive an embed on key business events (registration, login, 2FA changes, payments, VPS/hosting creation, support tickets, fraud blocks). Driven by the same PG `LISTEN/NOTIFY` pipeline via a dispatcher subscribed to `notificationService`; webhook URLs encrypted at rest; fire-and-forget delivery that can never break the originating flow. Managed under Admin → Brand & Comms → Discord Webhooks
- **Slack Webhooks** — Same event pipeline as Discord webhooks, delivered to admin-configured Slack incoming-webhook destinations instead (`slackWebhookService.ts`, `slack_webhooks` table from migration 134). Admins choose which event types each destination receives; URLs encrypted at rest; fire-and-forget with a bounded retry honoring Slack's `429 Retry-After`. Managed under `/api/admin/slack-webhooks`
- **Notification Preferences** — New users default to only "Email Notifications" enabled (billing/security/maintenance alerts off); existing users' stored preferences are unchanged

---

## IP Detection

- **Client IP Resolution** — Multi-header IP detection (X-Forwarded-For, True-Client-IP, etc.)
- **cPFence** — Server-side network protection (outside app); in-app FraudLabsPro for register + wallet order create
- **FraudLabsPro** — Proxy/VPN/Tor/disposable-email screening on register + wallet order create (capture reuses the recorded check)

---

## Admin Dashboard

- **Cockpit** — `/admin` WiseCP-style 8-figure strip (income, cash, clients, tickets, overdue invoices, upcoming payments, orders in progress, reminders) plus a per-staff reorderable widget grid persisted in `admin_dashboard_widgets`. Reminders, tasks, and notes live in `admin_dashboard_items` (create/complete on the dashboard).
- **User Management** — Search, view, edit, impersonate, promote users, bulk role/status updates, and user data exports
- **Platform Settings** — Global configuration (branding, contact info, availability hours)
- **Platform Maintenance** — Toggle maintenance mode with optional bypass code
- **Provider Configuration** — Manage Linode API tokens, allowed regions, display order
- **VPS Plan Wizard** — Map Linode plan IDs to retail pricing with markup and backup upcharges
- **Regions Management** — Manage VPS regions and availability
- **StackScripts Management** — Manage StackScripts available for deployment
- **Email Templates** — Handlebars-based email template CRUD including hosting lifecycle templates
- **Notification Queue** — Durable outbound email queue at `/admin/comms/notification-queue` (`/api/admin/notification-queue`). `emailService` enqueues rendered mail (AES-GCM at rest); a `STARTUP_SIDE_EFFECTS_ENABLED` worker delivers with retry. Password reset, email verification, and admin template tests request an immediate first attempt. Distinct from `/api/notifications` SSE.
- **FAQ & Contact Management** — Admin-editable FAQ categories/items and contact methods
- **Category Mappings** — White-label plan category names
- **Rate Limit Monitoring** — View and configure rate limit metrics, per-user/org/API-key overrides, and Discord threshold-spike alerts
- **GitHub Integration** — Optional GitHub token for update checking
- **Billing Administration** — View all billing cycles, failed charges, wallet balances, disputes, dunning, and analytics
- **Coupons** — Promotional codes (`/admin/billing/coupons`) for first-order checkout discounts, with a page-level system kill switch plus per-coupon enable
- **Tax Rules** — Country/region exclusive tax rates (`/admin/billing/tax-rules`), with a page-level system kill switch plus per-rule enable
- **Reports** — Period-over-period comparison of new clients, active VPS/hosting/App Platform counts, invoices/revenue, and support tickets (`/admin/system/reports`, `GET /api/admin/reports?from=&to=`)
- **Automation** — Panel cron catalog at `/admin/system/automation`: list, pause/resume, run now, run history, and self-test (`/api/admin/automation`). Timers stay gated by `STARTUP_SIDE_EFFECTS_ENABLED`.
- **Fraud Protection** — FraudLabsPro workspace: checks, IP decisions, configuration, and Allow / Block / Trust reviews
- **Refund Management** — Create and process wallet-credit refunds
- **Web Hosting** — Enhance integration status, fleet oversight, plan sync, subscription oversight
- **Announcements** — Platform-wide announcement management
- **Documentation** — Knowledge base article CRUD
- **Blog CMS** — Post and category management with cover image upload and tag system
- **Support Tickets** — Cross-organization ticket management with assignment, SLA, departments, CSAT, macros, escalation, and bulk actions
- **Networking** — IP allocation, rDNS editing, IPv6 range management, firewall configuration, VLAN management
- **Server Management** — Server list, configuration, and bulk actions (delete, reboot, shutdown)
- **Service Requests** — Staff work queue at `/admin/compute/service-requests` for transfer, cancellation, and upgrade/downgrade requests (`service_requests`). Approve executes hosting/VPS cancel and VPS resize when the payload has a target plan; transfer stays staff-mediated. Customers can file cancellation and plan-change requests from VPS / hosting detail. Instant VPS Change Plan and hosting list cancel remain.
- **Provisioning Queue** — Durable Linode/Enhance create/terminate/suspend/unsuspend jobs at `/admin/compute/provisioning` (`provisioning_jobs`). Request-path APIs enqueue then inline-drain so create/purchase contracts stay the same; failed jobs retry with backoff or one-click admin retry. Pending jobs can be canceled; failed jobs can be dismissed so they are not retried.
- **Volume Pricing** — Volume type and billing configuration
- **Theme Management** — Theme preset configuration, UI branding assets (logo, favicon) management

---

## User Interface & Design System

- **Responsive Design** — Mobile-first with dedicated mobile hooks (`use-mobile.tsx`, `use-orientation.tsx`, `use-virtual-keyboard.tsx`)
- **Theme System** — Backend-stored multi-color theme presets with dark/light mode support, applied to invoices and exports. Presets change brand colors only; corner radius is not per-preset. Light-mode surfaces are tinted (off-white background, white cards, darker hairlines) via the mono neutral baseline that every non-brand-kit preset shares.
- **Square geometry** — Global zero radius tokens (`--radius` / `--radius-*` = `0` in `src/index.css`; `radius: "0"` in `src/theme/presets.ts` shared tokens). Shared chrome (buttons, cards, inputs, dialogs, frames) uses sharp corners (`rounded-none`) across portal, admin, and marketing. Reserve `rounded-full` for intentional circles only.
- **Command Palette** — Ctrl/Cmd + K for quick navigation via `cmdk`
- **shadcn/ui (radix-nova)** — Radix UI primitives with Tailwind v4 styling + `7ovr` blocks (`@7ovr` registry). Includes legacy Base UI compat shims (e.g. `onValueChange` on `<Input>`).
- **ReUI Integration** — Free `@reui` components/examples installed on demand via `npx shadcn@latest add @reui/<name> --yes`. On disk: `src/components/reui/` (alert, badge, filters, frame, stepper, timeline), `src/components/data-grid/`, `src/components/shared/` (frame, icon-stack, metric-cell, stat-card, …). Portal lists follow the VPS gold standard (see `git-docs/FRONTEND.md` portal checklist). Premium blocks / Motion Icons not licensed.
- **Accessibility** — Radix UI primitives provide ARIA roles, keyboard navigation, and focus management throughout.
- **Loading States** — Skeleton loaders, progress indicators, optimistic updates
- **Error Boundaries** — Graceful error handling with fallback UI
- **Marketing Pages** — Homepage with hero section, region globe, feature banners, and dashboard preview
- **ScrollArea Components** — Consistent scroll behavior across all panels via shadcn/ui ScrollArea
- **Console Stage Preview** — Interactive console preview component rendered on the marketing homepage (`src/components/home/HomeConsoleStage.tsx`).
- **Floating Dashboard Footer** — Animated footer with offset calculation for main content
