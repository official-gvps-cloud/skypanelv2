# Architecture

SkyPanelV2 system overview, high-level architecture, and application flow diagrams.

> **Back to**: [Docs index](README.md)

---

## System Overview

### What is SkyPanelV2?

SkyPanelV2 is gvps-cloud's complete business operations platform for managing our Linode VPS reselling business. The platform is split into three distinct product surfaces:

| Surface              | Description                                                                     | Users               |
| -------------------- | ------------------------------------------------------------------------------- | ------------------- |
| **Public Marketing** | Home, pricing, FAQ, about, contact, status, legal pages                         | Anonymous visitors  |
| **Customer Portal**  | Dashboard, VPS, block storage, App Platform (`/app-platform`), hosting, billing, support, SSH, organizations | Authenticated users |
| **Admin Dashboard**  | User management, billing ops, volume pricing, platform settings, provider config, impersonation | Admin users         |

### Revenue Model

```
Linode Base Cost  →  Admin Markup (per plan)  →  Customer Hourly Rate
Example: $0.0075/hr  →  +$0.0068/hr markup  →  $0.0143/hr to customer
         ($5.00/mo)     (+$5.00/mo)             ($10.00/mo)
```

VPS (and volumes / egress) billing is **hourly** — charges are deducted from the organization's prepaid wallet every hour via an automated cron scheduler. Customers fund their wallets through PayRam (card or crypto checkout).

**App Platform** is monthly prepaid from the shared main wallet (cancel-at-period-end, no proration). See [`features/app-platform.md`](./features/app-platform.md).

---

## High-Level Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ High-Level Architecture                                                    │
├────────────────────────────────────────────────────────────────────────────┤
│ Browser Client                                                             │
│   • React 18 SPA (TypeScript + Vite)                                       │
│   • xterm.js SSH terminal                                                  │
│                                                                            │
│ Frontend Layer                                                             │
│   • React Router v7 (route guards)                                         │
│   • TanStack Query (server state)                                           │
│   • shadcn/ui + Tailwind component system                                   │
│                                                                            │
│ Backend API Layer (Express.js)                                             │
│   • Middleware stack: fraudGate, auth, CORS, Helmet, rate limiting         │
│   • Route handlers serving REST endpoints                                  │
│   • Service layer for business logic                                       │
│   • Billing cron scheduler                                                 │
│                                                                            │
│ Data & External Services                                                   │
│   • PostgreSQL primary database                                            │
│   • WebSocket server for SSH bridge                                        │
│   • Linode/Akamai API for infrastructure + App Platform Linodes            │
│   • App Platform host agent (outbound WSS; Caddy + Docker)                 │
│   • PayRam self-hosted processor for payments (card + crypto)             │
│   • Enhance Hosting API for shared hosting                                 │
│   • cPFence (server-side host WAF / IP reputation — outside this app)      │
│   • FraudLabsPro API for signup + wallet-order-create screening            │
│   • Email providers (Resend · SMTP)                                        │
│   • PG LISTEN/NOTIFY for real-time events                                  │
│                                                                            │
│ Configuration Management                                                   │
│   • Core secrets & credentials loaded from .env on boot                    │
│   • Security settings (FraudLabsPro, Maintenance bypass) are DB-backed     │
│     platform_settings, initially seeded from environment variables as a    │
│     fallback/default mechanism.                                            │
│   • App Platform GitHub App (`platform_settings` key `github_app`) and     │
│     rDNS zone (`networking_config`) are admin-dashboard-backed; `.env`     │
│     GITHUB_APP_* / RDNS_BASE_DOMAIN remain seeds until a row is saved.     │
│                                                                            │
│ Key Flows                                                                  │
│   SPA → Router → TanStack Query → Middleware → Routes → Services            │
│   SPA (SSE) ← PG ← Services                                                │
│   SPA (WebSocket) ↔ WS ↔ Linode (SSH2)                                     │
│   Services ↔ PostgreSQL / Linode / PayRam / Enhance / Email                │
│   Cron → Services for hourly billing                                       │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## Application Flow Diagrams

### User Authentication Flow

```text
USER AUTHENTICATION FLOW
-----------------------------------------------------------------------------
1. Browser → Frontend: load /login
2. Frontend → API /api/auth/login: { email, password }
3. API → PostgreSQL: lookup user by email
4. API: bcrypt.compare(password, hash)
5. If user has 2FA:
     a. API → Frontend: { requires2FA: true, tempToken }
     b. Frontend → Browser: render OTP input
     c. Browser → Frontend: submit code
     d. Frontend → API /api/auth/verify-2fa: { tempToken, code }
     e. API: verify TOTP via otplib
6. API: jwt.sign({ userId, role, jti }) — jti is a stable UUID also stored in
   user_sessions (preserved across every /me + /refresh rotation so sessions
   can be remotely revoked via the blacklist; see Session Management flow)
7. API → Frontend: { token, user }
8. Frontend: AuthContext.setUser(), redirect to /dashboard

REGISTRATION FLOW (parallel path)
-----------------------------------------------------------------------------
1. Browser → Frontend: load /register
2. Frontend → API /api/auth/register: { email, password, name }
3. API → PostgreSQL: INSERT users
4. API → PostgreSQL: INSERT organizations (auto-create)
5. API → PostgreSQL: INSERT wallets (balance 0)
6. API → Email Service: send welcome email
7. API → Frontend: 201 { token, user }
```

### Session Management & Remote Revocation Flow

```text
SESSION MANAGEMENT FLOW
-----------------------------------------------------------------------------
1. Login/verify-email: mint jti = uuidv4(); jwt carries it.
2. Route: createSession({ jti, userId, ip, userAgent, token }) → user_sessions
   row (browser/OS parsed via ua-parser-js). Non-fatal on failure.
3. /me + /refresh: refreshToken preserves the SAME jti across re-signs;
   touchSession(jti) bumps last_active_at (throttled to once /5 min).
4. /settings → Security → Sessions: GET /api/auth/sessions lists active rows;
   each row tagged isCurrent where row.id === request jti.
5. Revoke another session: UPDATE user_sessions SET revoked_at = NOW()
   → tokenBlacklistService.revokeByJti(jti).
6. That device's next request: authenticateToken → isRevoked(token) → 401
   TOKEN_REVOKED → frontend logs the device out.

Note: the current session is not revocable from this UI (normal Logout handles
it). Impersonation tokens carry no jti, so they never appear in the list and
cannot be revoked here. See features/session-management.md.
```

### App Platform Provision + Agent Flow

```text
APP PLATFORM FLOW
-----------------------------------------------------------------------------
1. Admin enables the product on Feature Toggles (needs an active Linode
   provider at Admin → Compute → Providers + a real rDNS zone from
   Admin → Networking).
2. Admin sets GitHub App (optional, git deploys) on Health. rDNS is
   edited on Networking; Health shows the resolved zone read-only.
3. Customer → /app-platform/new: plan + region → debit
   the main wallet (SELECT … FOR UPDATE) → insert platform_servers + hidden
   vps_instances row (billingMode=platform_included).
4. Control plane upserts the agent StackScript, mints a 12h enroll token,
   creates the Linode with PANEL_URL / SERVER_ID / ENROLL_TOKEN / DEPLOY_TYPE
   and tags it APP_PLATFORM_TAG (Linode tag only; not the systemd unit).
   provider_instance_id is written immediately after Linode create.
5. StackScript installs Docker, Caddy, Node, then bootstrap.sh installs
   the hardcoded gvpscloud-agent.service unit and the agent bundle.
   Agent POSTs /api/platform/agent/enroll (fraudGate allowlisted;
   token is header/body only). The enroll hash is burned on the first
   successful WSS hello, not on POST /enroll, so StackScript retries work.
6. Jobs (app.deploy, domains.sync, cron.sync, …) ride that socket.
   Browser terminal uses a second WS (platformExecBridge + wsAuth cookie).
7. Caddy on the Linode serves {slug}.{hyphenated-ipv4}.{rdns-zone} and any
   verified custom domains (A, AAAA, or CNAME). basic_auth usernames are allowlisted
   (api/lib/caddyfileSafe.ts) before interpolation.

See features/app-platform.md.
```


### VPS Provisioning Flow

```text
VPS PROVISIONING FLOW
-----------------------------------------------------------------------------
1. User → Frontend: click "Create VPS"
2. Frontend → API /api/vps/providers
   • API queries service_providers (active = true)
   • Response: providers + allowed regions
3. Frontend → API /api/vps/plans?provider_id
   • API fetches vps_plans for provider
   • Response: plan specs with base + markup pricing
4. Frontend → API /api/vps/images?provider_id
   • API delegates to ProviderService → LinodeProviderService → Linode API /v4/images
   • Response: normalized image catalog
5. User configures plan/region/OS/password/SSH keys in UI
6. Frontend → API /api/vps (POST body with configuration)
7. API → DB: ensure wallet balance ≥ hourly rate
8. API → ProviderService → Linode API: create instance
   • Linode returns instance id + provisioning status
9. API → DB: insert vps_instances record
10. API → BillingService: billVPSCreation()
    • Billing service deducts first hour and records payment transaction
11. API → Frontend: 201 { instance }
12. Frontend → User: redirect to /vps/:id detail
```

### Hourly Billing Cycle

```text
HOURLY BILLING CYCLE (runs every 60 minutes)
-----------------------------------------------------------------------------
1. Scheduler → BillingService: runHourlyBilling()
2. BillingService → DB: fetch active VPS instances with last_billed_at ≤ 1 hour ago
3. For each instance:
     a. Load plan pricing (base + markup + backup)
     b. Compute hours elapsed and totalAmount = hourlyRate × hours
     c. Fetch wallet balance
     d. If balance sufficient:
          • Deduct wallet funds via walletService helper
          • Record payment_transactions entry
          • Insert vps_billing_cycles row (status: billed)
          • Update vps_instances.last_billed_at = NOW()
        Else (insufficient):
          • Insert vps_billing_cycles row (status: failed)
          • Emit warning for potential suspension
4. BillingService → Scheduler: summary { billedInstances, totalAmount, failures }
```

### SSH Console Access Flow

```text
SSH CONSOLE ACCESS FLOW
-----------------------------------------------------------------------------
1. Browser (xterm.js) → WebSocket Server: wss://host/api/vps/:id/ssh?token=JWT&rows=x&cols=y
2. WebSocket Server → Auth module: verify JWT and membership
3. Auth module → DB: fetch user + org membership → return success to WS server
4. WS server → DB: load vps_instance (IP + encrypted password) scoped to user org
5. WS server: decrypt stored credentials
6. WS server → SSH2 client: connect(host IP, root credentials)
7. SSH2 client ↔ VPS: TCP handshake on port 22 until ready
8. WS server → SSH2: open shell (term = xterm-256color, rows/cols as requested)
9. WS server → Browser: send { type: connected }
10. Interactive loop:
      • Browser inputs → WS server → SSH stream write
      • VPS output → SSH stream → WS server → Browser display
11. Resizes: Browser sends { rows, cols } → WS server → SSH stream.setWindow()
```

### Real-Time Notification Flow

```text
REAL-TIME NOTIFICATION FLOW
-----------------------------------------------------------------------------
1. User/system action → ActivityLogger.logActivity(event_type, entity, message)
2. ActivityLogger → DB: INSERT activity_logs row
3. DB trigger notify_new_activity() publishes payload via PG LISTEN/NOTIFY
   • Only fires for user-relevant events (vps.create, vps.boot, auth.login, etc.)
4. NotificationService listens on channel:
   • Receives payload, emits internal "notification" event
   • Streams payload to SSE endpoint subscribers
5. Browser connected to SSE endpoint receives event → updates badge/feed
```

### Organization & Multi-Tenancy Flow

```text
ORGANIZATION & MULTI-TENANCY MODEL
-----------------------------------------------------------------------------
User Account
  • Fields: id, email, role
  • Relationships: owns an organization, belongs to many via memberships

Organization (Tenant)
  • Attributes: id, name, slug, owner_id
  • Associated records: wallet (balance, currency), custom roles (permissions JSONB)

Membership Roles
  • Owner – full access
  • Admin – elevated access
  • Member – limited access

Org-Scoped Resources
  • VPS instances, SSH keys, support tickets, invoices, billing cycles, payment transactions

Invitations
  • Email + token + intended role; accepted via /organizations/invitations/:token

Relationship Summary
  • User owns Organization and may belong to multiple via Memberships
  • Organization links to Wallet, Roles, Members, Invitations, and all scoped resources
  • Members gain permissions derived from their role definitions
```

### Payment & Wallet Flow

```text
PAYMENT & WALLET FLOW (PayRam card/crypto checkout)
-----------------------------------------------------------------------------
1. User → Frontend: click "Add Funds" ($50)
2. Frontend → API /api/payments/create-payment { amount: 50 }
3. API → FraudLabsPro screen → payramService.createTopupIntent:
   cap checks → payram_payment_intents row (id doubles as PayRam invoiceID)
   → POST {PAYRAM_BASE_URL}/api/v1/payment → reference_id + hosted checkout URL
4. Frontend → User: open PayRam hosted checkout (new tab) → user picks
   card (on-ramp) or any supported coin/network and pays
5. PayRam → API: signed webhook POST /api/payments/payram/webhook
   (X-Payram-Signature = HMAC-SHA256 of raw body, keyed by the project API key)
6. payramService.applyPaymentStatus → DB: credit wallet by the ACTUAL received
   USD (filled_amount_in_usd; under/overpayment handled by definition), insert
   payment_transactions row (exactly-once via intent.credited_at + unique index),
   mark intent credited, auto-create the INV-TXN receipt invoice, send the
   payment_received receipt email
7. Frontend (polling /api/payments/payram/intents/:referenceId/status — UX only)
   → success + new balance → UI confirms funds added
8. Hourly billing cron later deducts usage fees from the wallet automatically
```

### Enhance Hosting Provisioning Flow

```text
ENHANCE HOSTING PROVISIONING FLOW
-----------------------------------------------------------------------------
1. User → Frontend: browse hosting plans
2. Frontend → API /api/hosting/plans: fetch available plans
3. User selects plan, provides domain
4. Frontend → API /api/hosting/purchase: { planId, domain, ... }
5. API → enhanceOnboardingService:
   a. Get/create Enhance customer org for user's organization
   b. Create hosting_subscription record
   c. Ensure the org's main wallet row exists
   d. Enhance API: add domain → issue SSL → create website
   e. Configure optional services (email, MySQL, apps)
6. API → hostingBillingService: deduct first month from the main wallet
   (skipped for the org's first trial on the plan — trials require no wallet
   balance; paid orders with insufficient balance fail with 409 code
   "insufficient_balance" before any rows are created, and the store
   redirects to /billing to fund the wallet)
7. If any step fails: rollback + credit wallet (compensating transaction)
8. API → Frontend: redirect to /hosting/:id detail page
```

### Hosting Management Flow

```text
HOSTING MANAGEMENT (per subscription)
-----------------------------------------------------------------------------
Website: /api/hosting/web — list, update, manage domains and settings
DNS: /api/hosting/dns — zone management, record CRUD
SSL: /api/hosting/ssl — certificate management, force HTTPS
Email: /api/hosting/email — mailboxes, autoresponders, client config
MySQL: /api/hosting/mysql — databases, users, privileges, SQL execution
WordPress: /api/hosting/wordpress — install, configure, manage
Joomla: /api/hosting/joomla — install, configure, manage
Node.js: /api/hosting/node — app management
Apps: /api/hosting/apps — PHP/LSAPI application hosting
FTP: /api/hosting/ftp — FTP account management
SSH: /api/hosting/ssh — SSH key management for hosting
Cron: /api/hosting/cron — scheduled job management
Backups: /api/hosting/backups — backup creation, restore, download
```

### Monthly Hosting Billing Cycle

```text
MONTHLY HOSTING BILLING CYCLE (runs daily to check due subscriptions)
-----------------------------------------------------------------------------
1. hostingBillingService → DB: fetch subscriptions where next_billing_date <= NOW()
2. For each subscription:
   a. Check main wallet balance for the org
   b. If sufficient:
        • Deduct monthly fee from the main wallet
        • Record payment transaction
        • Update next_billing_date (+30 days)
   c. If insufficient:
        • Mark subscription as past_due
        • Enhance API: suspend website
        • Record failed billing cycle
        • Notify user
3. If user adds funds and balance recovers:
   • Enhance API: unsuspend website
   • Reset subscription status to active
```

### Fraud Screening & Source-Block Flow

```text
FRAUD SCREENING + SOURCE BLOCK (FraudLabsPro v2 POST /order/screen)
-----------------------------------------------------------------------------
Registration (/api/auth/register):
  1. Trusted IP in fraud_ip_decisions → skip FLP HTTP, continue register
  2. Blocked IP → 403 { code:'fraud_blocked' } before account creation
  3. Otherwise one screenRegistration (v2 POST); persist check; blocked writes
     fraud_ip_decisions (origin='fraudlabspro') unless the row is already trusted
  4. Flagged checks stay in /api/admin/fraud-checks for review

Payment (/api/payments/create-payment):
  1. Trusted IP → skip screening; blocked IP → 403, no top-up intent created
  2. One screenPayment (payment_mode=other) when creating the intent; the
     recorded decision covers the whole payment lifecycle
  3. REJECT feedback is sent to FraudLabsPro when a screen blocks the top-up
  5. Clean capture → APPROVE feedback

Per-request enforcement (fraudGate middleware, api/app.ts, before smartRateLimit):
  - getClientIP(req) → getActiveFraudIpDecision(ip) [cached 30s, no FLP call]
  - trusted → next(); blocked → API 403 {code:'fraud_blocked'} or browser 302 /blocked
  - allowlist: GET /api/contact/config and /api/pricing/fx, plus POST-only public
    endpoints (GitHub webhook, /api/platform/deploy/ prefix) — login is deliberately NOT exempt
```

> Fail-closed: when FraudLabsPro is enabled, registration and payment screens
> deny on upstream/malformed responses. Fail-closed screens do not persist an
> IP block. Trusted decisions bypass both the gate and screening; FLP writes
> cannot overwrite trust. See [SECURITY.md](SECURITY.md) "Fraud Prevention".

### VPS Volume Provisioning & Billing Flow

```text
VPS BLOCK STORAGE VOLUMES (api/routes/vps/volumes.ts)
-----------------------------------------------------------------------------
Create + attach:
  1. User → POST /api/vps/:id/volumes { label, size_gb, encryption_enabled }
  2. Route → volumePricingService: read live volume_pricing; validate size/count
  3. Route → wallet pre-check (first hour must be affordable)
  4. Route → volumeHelpers.createAttachedVolume: provider create + attach (region
     inherited from the VPS); insert volumes row
  5. VolumeBillingService.chargeVolumeCreation: debit wallet, write
     payment_transactions + volume_billing ledger row, advance billing cursor
  6. logActivity(volume.created)

Lifecycle (provider-neutral, region-scoped):
  - Detach  → POST /:id/volumes/:volId/detach  (portable; still billed)
  - Attach  → POST /:id/volumes/attach { volume_id } (same region only)
  - Resize  → POST .../resize { size_gb }  (grow-only)
  - Delete  → deleteVolumeFinalize: detach → provider-delete → finalize bill
              → mark volumes.status='deleted'

Hourly billing (VolumeBillingService.runHourlyBilling, mirroring VPS billing):
  - Bills every active volume whose cursor is ≥1h stale; only full hours charge
  - Wallet debit + ledger insert + cursor advance in one transaction (FOR UPDATE)
  - On insufficient funds: write 'failed' ledger row, do NOT advance cursor
    (retried next cycle — no revenue lost)
Pricing: per_gb_hour = (base + markup) / 730, × size_gb (same /730 as vps_plans)
```

### VPS Rescue Mode Flow

```text
VPS RESCUE MODE (api/routes/vps/rescue.ts)
-----------------------------------------------------------------------------
Enter:
  1. User → POST /api/vps/:id/rescue
  2. Route → api/lib/rescueKey.ts: generate/encrypt rescue SSH keypair
  3. Route → provider: boot instance into rescue profile (rescue disks)
  4. User connects via serial-console SSH; optional root password reset
  5. Built-in recovery cheatsheet (src/pages/vps-detail/RecoveryCheatsheet.tsx)
Exit:
  1. User → POST /api/vps/:id/rescue/exit
  2. Route → provider: reboot back to the normal boot profile
```

### Refund Flow

```text
REFUND FLOW
-----------------------------------------------------------------------------
Automatic (VPS deletion):
  1. User → API /api/vps/:id (DELETE)
  2. API → billingService.finalizeVPSDeletion: settle unused prepaid hour /
     outstanding charges against the instance org wallet (charge settle —
     not createProratedVpsRefund; that helper exists but is not wired to delete)
  3. API → DB: wallet debit/credit as settle requires; no automatic provider refund

Automatic (Hosting cancellation):
  1. User → API hosting cancel
  2. API → refundService.createProratedHostingRefund: remaining days on paid cycle
  3. API → DB: credit main wallet; mark refund completed

Manual (Admin-initiated wallet refund):
  1. Admin → GET /api/admin/refunds/context (org + original_transaction_id)
     for maxRefundable (provider capture refunds retired with the PayPal rail;
     paypal_capture_id remains queryable for historical rows)
  2. Admin → POST /api/admin/refunds: amount capped to the source transaction
  3. Admin → POST /api/admin/refunds/:id/process: debit-first under wallet
     FOR UPDATE, mark processing, then credit the org wallet
```

### Notes System Flow

```text
NOTES SYSTEM
-----------------------------------------------------------------------------
Personal Notes:
  • User → /api/notes (personal): CRUD notes scoped to user
  • Frontend: src/pages/Notes.tsx with NotesBoard (kanban-style)

Organization Notes:
  • User → /api/notes (org): CRUD notes scoped to organization
  • Frontend: src/pages/Notes.tsx + OrganizationNotesSection with NotesBoard
  • Permission-gated: requires notes_view / notes_manage
```

### Support Ticket System Flow

```text
SUPPORT TICKET SYSTEM
-----------------------------------------------------------------------------
Customer:
  1. User → Frontend /support: view/create tickets
  2. Frontend → API /api/support/tickets (POST): { subject, message, priority, category, vps_id?, hosting_subscription_id? }
     • File uploads are staff-only — customer attach endpoints return 403.
  3. API → DB: INSERT support_tickets with hosting/VPS snapshot fields and SLA (due_by).
     • Attachments are staff-only (admin uploads), structurally validated and
       MD5-hashed for integrity/dedup.
  4. API → ticketNotificationService: email staff on new ticket
  5. User → API /api/support/tickets/:id/replies (POST): add message
  6. PG LISTEN/NOTIFY pushes updates to connected clients

Admin:
  1. Admin → /api/admin/tickets: list all tickets with filters
  2. Admin → /api/admin/tickets/:id/replies (POST): staff reply (sets has_staff_reply flag, optionally internal-only)
  3. Admin → /api/admin/tickets/:id/status (PATCH): transition status (or bulk-status)
  4. Admin → /api/admin/tickets/macros (POST/GET): quick-reply macros
  5. Assign: PUT /api/support/tickets/:id/assign (single) or
     POST /api/admin/tickets/bulk-assign (bulk)
  6. Admin → /api/admin/tickets/:id/escalate (PATCH): flag ticket for escalation
  7. Permission-gated: tickets_view, tickets_create, tickets_manage
```

### Blog System Flow

```text
BLOG SYSTEM
-----------------------------------------------------------------------------
Public:
  1. Visitor → Frontend /blog: browse published posts with category filtering
  2. Visitor → Frontend /blog/:year/:slug: view individual post
  3. Frontend → API /api/blog/posts: fetch published posts (status = 'published', deleted_at IS NULL)
  4. Frontend → API /api/blog/posts/:year/:slug: fetch single post by slug + year

Admin CMS:
  1. Admin → /api/admin/blog/posts: CRUD blog posts (draft/published)
  2. Admin → /api/admin/blog/categories: manage categories
  3. Admin → /api/admin/blog/tags: manage tags
  4. Cover image upload via multer, OG image generation from title
```

### Platform Maintenance Mode Flow

```text
PLATFORM MAINTENANCE MODE
-----------------------------------------------------------------------------
Enable:
  1. Admin → API /api/admin/platform (PATCH): { maintenance_mode: true, maintenance_code?: "..." }
  2. API → DB: UPDATE platform_settings SET maintenance_mode = true

Guard Behavior (frontend MaintenanceGuard):
  • Non-admin users → redirected to /maintenance
  • Admin users → always bypass (full access)
  • /blog, /login routes → accessible with maintenance code
  • /api/site-status → public endpoint returns { maintenance_mode: true }

Disable:
  1. Admin → API /api/admin/platform (PATCH): { maintenance_mode: false }
  2. All users regain normal access
```

### Egress Credit Refund Flow

```text
EGRESS CREDIT REFUND
-----------------------------------------------------------------------------
1. User → Organizations → Egress: refund to wallet (amount USD)
2. Frontend → GET /api/egress/credits (maxRefundableUsd from provenance)
3. Frontend → POST /api/egress/credits/refund/wallet: { organizationId, amount }
4. API → computeEgressRefundableLimits:
     unconsumed purchased GB = purchased − customer_refunded − hourly consumed
     (admin_add never increases refundable USD)
5. API → DB: debit organization_egress_credits; INSERT egress_credit_packs
     (adjustment_type = 'customer_refund'); credit main wallet
6. API → Frontend: return updated credit + wallet balances
```

> **Back to**: [Docs index](README.md)
