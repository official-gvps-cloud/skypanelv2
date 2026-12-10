# Backend Architecture

Express.js API technology stack, route inventory, middleware, service layer, and provider architecture.

> **Back to**: [Docs index](README.md)

---

## Technology Stack

| Technology              | Purpose                                            |
| ----------------------- | -------------------------------------------------- |
| **Express 4**           | HTTP framework with middleware pipeline            |
| **TypeScript (ESM)**    | Type-safe backend with ES module imports           |
| **PostgreSQL**          | Relational database with UUID PKs, JSONB, triggers |
| **JWT (jsonwebtoken)**  | Stateless authentication tokens                    |
| **bcryptjs**            | Password hashing                                   |
| **ssh2**                | SSH protocol client for terminal bridge            |
| **ws**                  | WebSocket server for SSH bridge                    |
| **Helmet**              | Security headers                                   |
| **express-rate-limit**  | Tiered rate limiting                               |
| **ioredis + rate-limit-redis** | Redis-backed rate limiting                 |
| **Handlebars**          | Email template rendering                           |
| **nodemailer + Resend** | Email delivery with provider fallback              |
| **pdfkit**              | PDF document generation (e.g., invoices)           |
| **multer**              | File upload handling                               |
| **dompurify**           | HTML sanitization                                  |
| **cookie-parser**       | Cookie handling                                    |

---

## API Route Map

```text
API ROUTE MAP (grouped)
-----------------------------------------------------------------------------
Core
  /api/auth, /api/vps, /api/payments, /api/organizations,
  /api/support, /api/support-chat (AI chat SSE), /api/ssh-keys, /api/invoices,
  /api/egress, /api/api-keys, /api/notes, /api/blog, /api/reserved-ips

Hosting (Enhance Integration)
  /api/hosting/status (public), /api/hosting/plans, /api/hosting/regions,
  /api/hosting/services, /api/hosting/purchase,
  /api/hosting/services/:id/convert-trial,
  /api/hosting/web, /api/hosting/apps, /api/hosting/backups,
  /api/hosting/cron, /api/hosting/dns, /api/hosting/email,
  /api/hosting/ftp, /api/hosting/joomla, /api/hosting/mysql,
  /api/hosting/node, /api/hosting/ssh, /api/hosting/ssl,
  /api/hosting/wordpress, /api/hosting/postgresql, /api/hosting/openclaw

App Platform (dedicated Docker Linodes)
  /api/platform/status, /api/platform/plans, /api/platform/regions,
  /api/platform/servers, /api/platform/apps, /api/platform/deployments,
  /api/platform/domains, /api/platform/jobs, /api/platform/store,
  /api/platform/billing (billing cycles — App Platform bills from the shared main wallet),
  /api/platform/github (status, install-url, callback, repos, branches, disconnect),
  /api/platform/github/webhook (HMAC, public),
  /api/platform/agent (enroll, bootstrap, bundle, unit, WSS),
  /api/platform/servers/:id/ipv6 (GET live SLAAC, POST …/assign),
  /api/platform/servers/:id/images (GET list job, POST …/pull, DELETE body id/ref),
  /api/platform/firewalls (org-wide live list; platform_view),
  /api/platform/apps/:id/deployments/:deploymentId/cancel + /jobs/:id/cancel
    (customer queued-job cancel; platform_manage; running = 409)

Activity & Notifications
  /api/activity, /api/activities, /api/notifications

Content & Configuration
  /api/faq, /api/contact, /api/theme, /api/pricing, /api/health,
  /api/documentation, /api/announcements, /api/notes, /api/egress,
  /api/blog, /api/site-status

Admin Surface (api/routes/admin/index.ts — 48 route files)
  Prefix-mounted:
    /api/admin/networking, /users, /billing, /volume-billing,
    /email-templates, /contact, /activity, /announcements, /ssh-keys,
    /platform, /app-platform, /faq, /documentation, /github, /enhance, /linode,
    /refunds, /coupons, /tax-rules, /fraud-checks, /blog, /webhooks, /sessions,
    /api-keys, /slack-webhooks, /support-chat, /reserved-ip-pricing,
    /dashboard-widgets, /service-requests, /provisioning, /reports, /security-parity,
    /notification-queue, /automation
    (/enhance mounts two routers: enhance.ts + enhanceServers.ts → /enhance/servers/*)
  Mounted at "/" (paths declared inside each sub-router):
    theme, rate-limits, tickets, plans, providers, organizations,
    egress, servers, stackscripts, upstream, category-mappings

  Note: /api/admin/volume-billing is served by api/routes/admin/volumePricing.ts
  (file name and mount path differ).
```

**Core Routes:**

- `/api/auth` — login, register, 2FA, password reset, email verification, sessions (list + revoke)
- `/api/vps` — CRUD, actions, providers, plans, images. Modular sub-routers under `api/routes/vps/`:
  - `instances.ts` — CRUD, power, rebuild
  - `disks.ts` — disk CRUD/resize/clone/password
  - `volumes.ts` — block storage volume create/attach/detach/resize/delete (cross-VPS + per-VPS)
  - `rescue.ts` — rescue mode enter/exit
  - `firewalls.ts`, `networking.ts`, `backups.ts`, `stats.ts`, `plans.ts`, `providers.ts`, `stackscripts.ts`, `activity.ts`, `serviceRequests.ts` (customer cancel/upgrade/downgrade queue)
- `/api/payments` — PayRam crypto top-ups (create + signed webhook + intent status), wallet, history
- `/api/organizations` — CRUD, members, invitations, roles. Invitation **GET** `/invitations/:token` (validate) and **POST** `/invitations/:token/decline` are public (token is the secret; no auth). **POST** `/invitations/:token/accept` requires auth (email must match).
- `/api/support` — tickets, replies, attachments, departments, CSAT, and public guest-token routes (`/guest/:token`)
- `/api/ssh-keys` — CRUD, Linode sync
- `/api/invoices` — list, detail, PDF
- `/api/notes` — personal and organization notes
- `/api/egress` — egress credit management
- `/api/api-keys` — User API key CRUD; rotation lives on the auth router (`POST /api/auth/api-keys/:id/rotate`)
- `/api/blog` — public blog posts, categories, tags (must be before notesRoutes)
- `/api/changelog` — public AI-summarized changelog entries
- `/api/site-status` — public site status and maintenance mode
- `/api/platform` — App Platform customer + agent routes (`api/routes/platform/`). Customer APIs need `platform_view` / `platform_manage`. Agent enroll/bootstrap is token-auth and fraudGate-allowlisted. Bootstrap installs the hardcoded `gvpscloud-agent` unit (do not interpolate `APP_PLATFORM_TAG` into the shell). Distinct from `/api/admin/platform` (support hours).

**Activity & Notifications:**

- `/api/activity` — user activity feed
- `/api/activities` — activity logging
- `/api/notifications` — SSE stream (cookie auth via `authenticateSSE`), mark read
- `/api/admin/notification-queue` — admin outbound email delivery queue (list / retry / retry-all-failed). Distinct from `/api/notifications`.

**Content & Config:**

- `/api/faq` — public FAQ content
- `/api/contact` — contact form (`GET /config` public/allowlisted; `POST /` rate-limited, not allowlisted)
- `/api/theme` — theme presets
- `/api/pricing` — public pricing data
- `/api/pricing/fx` — public USD→display FX snapshot (Frankfurter cache; fail-closed to USD-only)
- `/api/health` — health check
- `/api/notes` — personal and organization notes

**Admin Routes (`/api/admin/`*):**

- `/api/admin/theme` — theme presets and UI branding assets (logo, favicon)
- `/api/admin/rate-limits` — rate limit overrides (users/orgs/api-keys) and monitoring
- `/api/admin/tickets` — support ticket operations, attachments, macros, departments, SLA, CSAT, guest-return URLs, and bulk actions
- `/api/admin/plans` — VPS plan configuration
- `/api/admin/providers` — provider configuration
- `/api/admin/users` — user admin operations, bulk role/status updates, and data export
- `/api/admin/organizations` — organization admin operations
- `/api/admin/egress` — egress pricing, live usage, monthly execute, retry-failed, history
- `/api/admin/servers` — server operations and bulk actions (delete/reboot/shutdown)
- `/api/admin/sessions` — active session tracking and impersonation management
- `/api/admin/dashboard-widgets` — per-staff cockpit widget layout (`GET`/`PUT`), cheap summary (`GET /summary`), and per-staff reminders/tasks/notes (`GET`/`POST /items`, `PATCH`/`DELETE /items/:id`)
- `/api/admin/stackscripts` — StackScript configuration
- `/api/admin/upstream` — upstream/provider sync settings
- `/api/admin/platform` — platform settings (support hours / maintenance)
- `/api/admin/app-platform` — Plans, store, fleet, billing, health. Also `GET`/`PUT /github` (dashboard GitHub App; secrets never echoed) and `PUT /rdns` (writes `networking_config`). `POST /jobs/clear-queued` and `POST /servers/:id/jobs/clear-queued` soft-cancel waiting jobs (not running). Product switch is Feature Toggles (`PATCH /status`), not a duplicate toggle on this page. Distinct from `/api/admin/platform` (support hours).
- `/api/admin/billing` — billing management, including invoice ledger mutations (`PUT /invoices/:id`, line items, payment history) on `invoiceLedger.ts` (mounted on the same `/billing` prefix). Line edits and recorded payments do not debit wallets.
- `/api/admin/reports` — period-over-period admin report (`?from=&to=` UTC dates; clients, services, invoices/revenue, support)
- `/api/admin/security-parity` — 2FA policy, admin IP allowlist, and panel backup settings
- `/api/admin/automation` — panel cron catalog (`GET /tasks`, `GET /tasks/:id/runs`, `POST /tasks/:id/toggle`, `POST /tasks/:id/run`, `POST /self-test`)
- `/api/admin/volume-billing` — volume type and billing management
- `/api/admin/email-templates` — email template CRUD
- `/api/admin/notification-queue` — outbound email queue (list, retry, retry-all-failed). Not `/api/notifications` (customer SSE).
- `/api/admin/contact` — contact messages
- `/api/admin/activity` — admin activity log
- `/api/admin/faq` — FAQ management
- `/api/admin/github` — GitHub integration
- `/api/admin/category-mappings` — white-label categories
- `/api/admin/ssh-keys` — admin SSH key management and bulk delete
- `/api/admin/documentation` — documentation article CRUD
- `/api/admin/networking` — rDNS and IPv6 networking config
- `/api/admin/announcements` — platform announcements
- `/api/admin/enhance` — Enhance hosting integration status, plan sync, subscription oversight
- `/api/admin/fraud-checks` — FraudLabsPro workspace APIs: summary, checks, review (allow/block/trust), IP decisions CRUD, configuration
- `/api/admin/refunds` — refund creation and management
- `/api/admin/coupons` — coupon CRUD plus system kill switch
- `/api/admin/tax-rules` — exclusive tax rule CRUD plus system kill switch
- `/api/admin/service-requests` — staff work queue for transfer / cancellation / upgrade / downgrade (list + create + approve/reject/complete; approve executes cancel/resize where a product API exists; `logActivity`)
- `/api/admin/provisioning` — durable provider job queue (`GET /jobs`, `POST /jobs/:id/retry`, `POST /jobs/retry-all-failed`, `POST /jobs/:id/cancel`, `POST /jobs/:id/dismiss`)
- `/api/admin/blog` — blog post and category management (CRUD, cover images, tags)
- `/api/admin/webhooks` — Discord webhook destinations (encrypted URLs + event_types)

---

## Route Authoring Conventions

Rules that apply to every file under `api/routes/**`.

### Auth middleware

Apply auth once at the router level, not per-handler:

```typescript
const router = express.Router();
router.use(authenticateToken, requireOrganization); // everything below is protected
```

Admin routers use `requireAdmin` instead of (or in addition to) `requireOrganization`.

### Imports

The backend is ESM — **all local imports need the `.js` extension**, even from `.ts` sources:

```typescript
import { query } from '../lib/database.js';
import { config } from '../config/index.js';
import { handleProviderError } from '../lib/errorHandling.js';
```

### Config

Never read `process.env` directly in route or service code. Use the typed `config` proxy, which centralizes parsing, defaults, and validation:

```typescript
import { config } from '../config/index.js';
const port = config.PORT;
```

### Error responses

| Scenario | Shape |
|----------|-------|
| Validation (400) | `{ error: 'Validation failed', errors: errors.array(), code: 'VALIDATION_ERROR', timestamp: new Date().toISOString() }` |
| Business logic 4xx | `{ error: 'Human-readable message' }` |
| Provider/Linode errors | `handleProviderError(res, error, 'context')` from `../lib/errorHandling.js` |

### Organization isolation

Every resource query **must** be scoped to `organization_id`. Never query across orgs:

```typescript
// ✅ scoped
await query('SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2', [id, orgId]);
// ❌ leaks across tenants
await query('SELECT * FROM vps_instances WHERE id = $1', [id]);
```

### Activity logging

Log significant actions after a successful mutation:

```typescript
import { logActivity } from '../services/activityLogger.js';
await logActivity(userId, organizationId, 'vps.created', `Created VPS ${label}`, { vpsId });
```

Common action types: `vps.created`, `vps.deleted`, `vps.rebuilt`, `vps.power_on`, `vps.power_off`, `ssh.session_started`, `billing.credited`, `support.ticket_created`, `support.ticket_replied`, `blog.post_created`, `blog.post_updated`.

### Globally applied `/api` middleware

Registered in `api/app.ts` ahead of the route mounts, so individual routers do not repeat them:

- `csrfProtection` (`api/app.ts:282`)
- `authenticateApiKey` (`:296`) + `enforceApiKeyRoutePermissions` (`:297`)
- `rejectApiKeyComputeMutations` (`:298`) — API keys are **read-only for compute**: every non-GET under `/api/vps`, `/api/platform`, `/api/reserved-ips`, `/api/firewalls` gets `403 API_KEY_COMPUTE_MUTATION_DENIED`. Dashboard cookie/JWT sessions pass through; hosting/billing/ssh-keys/support stay fully scriptable. GVPS does not permit reselling its Linode integration, so programmatic creation/modification of Linode-backed resources is disabled (see `api/routes/apiKeys/middleware.ts`; mirror the prefix list in `scripts/lib/api-docs-surface.mjs` — consumed by `gen-openapi.mjs` + `audit-api-docs.mjs` for `dashboardOnly` / `x-dashboard-only` / `client`).
- `addRateLimitHeaders` (`:300`)
- `smartRateLimit` (`:301`)

---

## Middleware Pipeline

```text
MIDDLEWARE PIPELINE
-----------------------------------------------------------------------------
Incoming Request
  → requireHttps (enforce HTTPS in production)
  → Helmet
  → CORS
  → Body parsers (JSON + URL-encoded)
  → csrfProtection (API routes only)
  → fraudGate (allowlist → trusted IP → blocked IP → next)
  → authenticateApiKey + enforceApiKeyRoutePermissions
    (optional API-key auth — runs BEFORE rate limiting so smartRateLimit
    can bucket by API key instead of falling back to anonymous-by-IP)
  → Rate-limit headers
  → Smart rate limiter (API routes only, Redis-backed)
  → Express router
      ↳ Per-route stack: authenticateToken → checkPermission
                         → hosting feature gate (optional, for hosting routes)
                         → impersonation → express-validator → handler
```

Key middleware files in `api/middleware/`:
- `fraudGate.ts` — site-wide source block (before rate limit): `fraud_ip_decisions` trusted/blocked
- `securityParity.ts` — post-auth 2FA enrollment + admin IP allowlist (B10); empty allowlist / disabled toggles skip
- `auth.ts` — JWT verification, role/permission checks, impersonation
- `hosting.ts` — feature gate for hosting routes (checks Enhance integration enabled)
- `platform.ts` — App Platform runtime enable gate (`requirePlatformEnabled`, `requirePlatformEnabledForUsers`)
- `csrfProtection.ts` — CSRF token validation for mutating requests (uses `api/lib/authCookies.ts`)
- `permissions.ts` — Organization-based RBAC permission checks
- `rateLimiting.ts` — Smart rate limiting with per-user/org/API-key overrides; named limiters (`contactFormRateLimiter`, `registerRateLimiter`, login, password-reset, email-verify). IP allow/block is `fraudGate` / `fraud_ip_decisions`, not this limiter.
- `sseAuth.ts` — shared cookie-based SSE auth for EventSource streams (uses `authenticateSSE`)
- `hostUtils.ts` — request host/origin resolution helpers
- `vpsHosting.ts` — VPS-scoped hosting feature gating
- `security.ts` — Helmet-based security headers, CSP, nonce
- `requireHttps.ts` — HTTPS enforcement in production

---

## Service Layer Architecture

```text
SERVICE LAYER ARCHITECTURE
-----------------------------------------------------------------------------
HTTP Route Handlers (auth.ts, payments.ts, organizations.ts, support.ts,
                     route index modules under admin/ and vps/)
   ↓ delegate to
Service Layer (authService, linodeService, billingService, payramService,
              walletService, emailService, activityLogger, notificationService, invoiceService,
              themeService, categoryMappingService, egressBillingService,
              enhanceService, enhanceOnboardingService, enhanceToggle,
              hostingBillingService, refundService, fraudLabsProService,
              ticketNotificationService, supportDeskService,
              provisioningQueueService,
              notes service, tokenBlacklistService, sessionService, etc.)

Service Layer depends on:
  • Provider abstraction: ProviderFactory → IProviderService → LinodeProviderService/BaseProviderService
  • Shared libraries (api/lib/): database.ts, crypto.ts, providerTokens.ts, whiteLabel.ts,
    validation.ts, errorHandling.ts, authCookies.ts, wsAuth.ts, ipDetection.ts
  • Provider error normalization lives at api/services/providers/errorNormalizer.ts
  • Background workers: automation catalog (hourly VPS/volume/egress/hosting/platform billing, resize polls,
                        changelog sync, panel backup, metrics persistence), provisioning queue (SKIP LOCKED + backoff),
                        notification queue worker (outbound email), NotificationService (LISTEN/NOTIFY)
```

**Key Services:**

| Service | Purpose |
| ------- | ------- |
| `enhanceService.ts` | Enhance control panel API wrapper |
| `enhanceOnboardingService.ts` | Customer org/website provisioning via Enhance |
| `enhanceToggle.ts` | Feature flag checks for hosting |
| `hostingBillingService.ts` | Monthly recurring billing for hosting subscriptions |
| `volumeBillingService.ts` | Hourly billing engine for block storage volumes (creation→deletion) |
| `volumeHelpers.ts` | Volume create/attach/detach/resize/delete-finalize + orphan reconciliation |
| `volumePricingService.ts` | Singleton `volume_pricing` config + per-GB rate math (`/730` convention) |
| `refundService.ts` | Wallet-only refunds (hosting/VPS prorate); PayPal provider refunds retired |
| `invoiceLedgerService.ts` | AR invoice line items, tax/discount, due dates, payment history (does not debit wallets) |
| `fraudLabsProService.ts` | FraudLabsPro screening (one register screen; one payment screen on crypto top-up create) |
| `fraudIpDecisionService.ts` | Trusted/blocked IP decisions for fraudGate; FLP writes cannot overwrite trust |
| `openclawGateway.ts` | OpenClaw Gateway protocol v4 client (Ed25519 device identity, challenge-nonce signing; Enhance 12.25.8+ always requires pairing — bridge auto-approves its own device via Enhance devices API) |
| `openclawChatBridge.ts` | WebSocket chat proxy bridge for OpenClaw |
| `ticketNotificationService.ts` | Support ticket email/real-time notifications |
| `supportDeskService.ts` | Departments, CSAT, guest-ticket tokens, avg first-response, mark-reply-private |
| `discordWebhookService.ts` | Discord webhook dispatcher — subscribes to `notificationService` events, matches `event_type` against each webhook's `event_types`, sends fire-and-forget embeds with bounded retry (5s timeout, honors Discord 429 `Retry-After`); started inside the `STARTUP_SIDE_EFFECTS_ENABLED` block |
| `notes.ts` | Personal and organization notes |
| `tokenBlacklistService.ts` | JWT token blacklist management |
| `sessionService.ts` | Tracks signed-in sessions (`user_sessions`); each row's `id` mirrors the JWT `jti` so a session can be revoked via the blacklist. See [Session Management](features/session-management.md) |
| `serviceRequestService.ts` | Staff-mediated service work queue (transfer / cancellation / upgrade / downgrade) |
| `provisioningQueueService.ts` | Durable Linode/Enhance lifecycle job queue (enqueue, SKIP LOCKED worker, retry) |
| `bruteForceProtectionService.ts` | Login brute-force protection |
| `emailTemplateService.ts` | Handlebars email template rendering |
| `notificationQueueService.ts` | Durable outbound email queue (AES-GCM payloads, SKIP LOCKED worker, admin retry) |
| `platformSettingsService.ts` | Platform-wide settings management |
| `platformStatsService.ts` | Platform statistics aggregation |
| `activityFeed.ts` | Activity feed query/aggregation |
| `activityEmailService.ts` | Activity event email notifications |
| `providerResourceCache.ts` | In-memory caching for provider API responses |
| `invitations.ts` | Organization invitation management |
| `ipService.ts` | IP address management |
| `roles.ts` | Organization role and permission management |
| `automationService.ts` | Named, pausable wrappers around panel crons with run history |
| `billingCronService.ts` | Low-balance reminder job (timer owned by the automation catalog) |

---

## Provider Architecture (Linode)

```text
PROVIDER ARCHITECTURE (LINODE)
-----------------------------------------------------------------------------
Database tables
  • service_providers: id, name, type='linode', encrypted API key, allowed regions
  • provider_region_overrides: provider_id + region filters

Factory Flow
  service_providers record → normalizeProviderToken() → ProviderFactory.create(type, token)

Provider Interface (IProviderService)
  createInstance, getInstance, listInstances, performAction,
  getPlans, getImages, getRegions, validateCredentials

Implementation
  ProviderFactory returns LinodeProviderService which wraps linodeService
  • Makes REST calls to api.linode.com/v4
  • Maintains in-memory cache for plans/images/regions
  • Applies provider_region_overrides filtering on regions

Error Handling
  errorNormalizer.ts — normalizes provider-specific errors into consistent API responses
```

---

## Hosting Service Architecture (Enhance)

```text
HOSTING SERVICE ARCHITECTURE (ENHANCE)
-----------------------------------------------------------------------------
Database tables
  • platform_integrations: Enhance connection config
  • hosting_plans: synced plan catalog with local pricing overrides (incl. trial_days)
  • hosting_subscriptions: customer subscriptions with org FK, status, dates,
    trial_ends_at / trial_converted_at (one trial per plan per org)
  • wallets: shared main wallet all products debit (hosting_wallets was merged
    into it by migration 178 and is kept zeroed for audit only)

Onboarding Flow
  Customer → /api/hosting/purchase → HostingBillingService.createInitialPurchaseCharge
    0. Trial check: plan trial_days > 0 and no prior trial on the plan for the
       org → trial (no wallet balance required, nothing debited, trial_ends_at set)
    1. Create/find Enhance customer org
    2. Create subscription record
    3. Add domain → install SSL → create website
    4. Configure email/MySQL/apps as needed
    5. Rollback + wallet credit on failure
  Wallet gating: GET /api/hosting/plans returns per-org trial_eligible; the
  store only requires wallet funds once that eligibility is used up and
  redirects to /billing (paid orders with insufficient balance get 409 code
  "insufficient_balance")

Billing Flow
  hostingBillingService (monthly cron)
    1. Fetch active subscriptions (unconverted trials excluded)
    2. Deduct monthly fee from the shared main wallet
    3. Suspend on insufficient balance via Enhance API
```

**Hosting utility helpers (`api/lib/`):**

| File | Purpose |
| ---- | ------- |
| `authCookies.ts` | Session authentication and CSRF cookie management utilities |
| `wsAuth.ts` | Shared WebSocket authentication helper (`authenticateWs`) |
| `hostingBackups.ts` | Backup management helpers |
| `hostingEnhanceOrg.ts` | Enhance org resolution |
| `hostingRouteHelpers.ts` | Shared route handler utilities |
| `activityFilters.ts` | Activity log filtering logic |
| `diagnostics.ts` | System diagnostics utilities |

> **Back to**: [Docs index](README.md)
