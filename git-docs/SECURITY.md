# Security Architecture

Data protection, encryption, access control, and rate limiting.

> **Back to**: [Docs index](README.md)

---

## Data Protection

```text
SECURITY ARCHITECTURE SNAPSHOT
-----------------------------------------------------------------------------
Encryption at Rest
  • Passwords – bcrypt hashes
  • SSH credentials – AES-256-GCM via SSH_CRED_SECRET
  • Provider API tokens – AES-256-GCM via PROVIDER_TOKEN_SECRET (falls back to SSH_CRED_SECRET)
  • TOTP 2FA seeds – AES-256-GCM via SSH_CRED_SECRET (dual-read for legacy plaintext)
  • Email-verify / password-reset codes – sha256(code + JWT_SECRET); plaintext only in email
  • Discord webhook URLs – AES-256-GCM via WEBHOOK_URL_SECRET (falls back to SSH_CRED_SECRET); decrypted only at send time, masked in all read responses
  • App Platform GitHub App PEM + webhook secret – AES-256-GCM (`encryptSecret(..., 'provider')`) in `platform_settings` key `github_app`; never returned by admin GET
  • JWT tokens – HMAC-SHA256 signatures
  • decryptSecret fails closed in production unless ALLOW_LEGACY_PLAINTEXT_SECRETS=true

Encryption in Transit
  • HTTPS/TLS (Caddy-managed certificates)
  • WSS for WebSocket terminals
  • Optional SSL for DB connections

Access Control Layers
  • RBAC (admin vs user) + org-scoped authorization
  • Multi-tenant isolation is application-layer only
    (organization_id scoping on every resource query,
    requireOrganization, membership checks)
  • Tiered rate limiting per role with overrides
```

### Provider credential storage (`service_providers`)

- The Linode API key is **admin-managed only** (`/admin/compute/providers`); no `.env` variable holds it. Encryption uses the dedicated `'provider'` key type (`PROVIDER_TOKEN_SECRET`, falling back to `SSH_CRED_SECRET`).
- `normalizeProviderToken` (`api/lib/providerTokens.ts`) is the single decrypt authority: it decrypts with the provider key first and transparently re-encrypts rows still stored under the legacy shared `'ssh'` key or legacy plaintext on first read. All consumers (admin validate/regions, SSH-key sync, diagnostics, the `linodeService` runtime resolver) go through it.
- Exposure rules: no HTTP response ever returns `api_key_encrypted` (ciphertext) or the plaintext key (SELECT/RETURNING lists exclude it; no "view key" feature); activity logs record field names only; logs never contain token fragments — not even masked prefixes; the decrypted value exists in process memory only while authorizing Linode API calls (short-TTL cache).
- Panel backups (`pg_dump`) contain the ciphertext but never the encryption key — keep backup destination access separate from `.env` access. Dump files are chmod 600.

---

## Authentication Security

```text
AUTHENTICATION SECURITY
-----------------------------------------------------------------------------
JWT Authentication
  • Stateless tokens signed with HMAC-SHA256 (JWT_SECRET)
  • Configurable lifetime via JWT_EXPIRES_IN (default: 24h)
  • Tokens sent as HTTP-only cookies (+ optional Authorization header)
  • Auth cookie maxAge is derived from JWT_EXPIRES_IN so jar TTL and JWT
    exp stay aligned (api/lib/authCookies.ts)

Sliding session model (intentional)
  • GET /api/auth/me and POST /api/auth/refresh re-sign a full new lifetime
    (expiresIn = JWT_EXPIRES_IN) while preserving the same jti
  • Effect: idle devices expire after JWT_EXPIRES_IN of inactivity; active
    users keep working without re-login (no absolute max session age)
  • There is no separate "absolute session cap" — longevity is controlled by
    idle TTL + explicit revoke (logout / Settings → Sessions / admin force-end)
  • Production recommendation: set JWT_EXPIRES_IN=24h or 12h. Prefer session
    revoke for stolen/lost devices over ultra-short JWT TTL alone (short TTL
    alone would force frequent re-auth and still wouldn't kill a live stolen
    cookie until it goes idle)

Token blacklist (logout + remote revoke)
  • Logout and session revoke write blacklist:<jti> (tokenBlacklistService)
  • Per-request isRevoked() rejects blacklisted tokens with 401 TOKEN_REVOKED
  • revokeByJti TTL = parse(JWT_EXPIRES_IN) + 1h buffer so the key outlives
    any sliding re-sign (must not use the session row's stale expires_at)

Session Management & Remote Revocation
  • Each login mints a stable jti claim (equal to the user_sessions row UUID)
    that is preserved across every /me + /refresh token rotation
  • Revoking a session writes blacklist:<jti>; the existing per-request
    isRevoked() check kills the device's live (rotated) token on its next
    request — no new enforcement path
  • Users list and revoke other sessions from Settings → Security → Sessions
    (the current session is not revocable from there)
  • See features/session-management.md and migration 088

Two-Factor Authentication
  • TOTP-based 2FA via otplib
  • QR code setup flow for authenticator apps
  • TOTP seeds stored AES-256-GCM encrypted at rest (encryptSecret type ssh);
    dual-read accepts legacy plaintext base32 secrets until re-enrollment
  • Temporary token during 2FA verification
  • Optional enforcement (B10): Admin → Security → Access can require 2FA for
    customers and/or admins. Defaults off. When enabled, sessions without 2FA
    are limited to /api/auth/me, logout/refresh, and 2FA setup/verify.
    Admin security-parity is not exempt; enroll before changing the policy.
    WebSocket upgrades (SSH, App Platform console, OpenClaw) resolve client
    IP with the same trusted-proxy rules as HTTP (`getClientIP` /
    `getUpgradeClientIp`); untrusted peers cannot spoof X-Forwarded-For.
  • 2FA cannot be disabled while the matching require toggle is on.

Admin IP allowlist (B10)
  • Optional lockdown for role=admin after authentication
  • Empty allowlist (the default) means no IP restriction
  • Saving a non-empty list requires the current admin IP to be included
  • Login from a non-allowed IP is refused with 403 ADMIN_IP_DENIED
  • Impersonation sessions skip this check (they are already non-admin)

Panel database backup (B10)
  • Conservative first version: api/services/panelBackupService.ts
  • Admin UI configures enabled + destination path + optional command
  • Cron stub in api/server.ts (setInterval, STARTUP_SIDE_EFFECTS_ENABLED);
    B1 automation catalog is not on this branch — register as
    system.panel_backup when that lands
  • pg_dump --format=custom to the destination, or an operator command
  • Refuses remote DATABASE_URL hosts unless PANEL_BACKUP_ALLOW_REMOTE=true
  • Refuses custom commands that look like DROP/TRUNCATE/DELETE
  • Config proxy: PANEL_BACKUP_ENABLED, PANEL_BACKUP_DESTINATION,
    PANEL_BACKUP_COMMAND, PANEL_BACKUP_INTERVAL_MS, PANEL_BACKUP_ALLOW_REMOTE

Password Security
  • bcrypt hashing (bcryptjs)
  • Password reset + email verification codes: 8-digit OTP emailed in
    plaintext; stored as sha256(code + JWT_SECRET). Dual-read accepts
    in-flight legacy cleartext codes until expiry. Rate limits remain the
    primary online brute-force control.
  • Brute force protection (bruteForceProtectionService)
    - Configurable lockout thresholds
    - Per-IP and per-account tracking

Admin Impersonation
  • Admins can act as any non-admin user for support (admin-to-admin forbidden)
  • Step-up required: admin password + TOTP when 2FA is enabled
    (AuthService.requireStepUpAuth) before minting the impersonation JWT
  • Visual banner indicator when impersonating
  • Server blocks all `/api/admin/*` while impersonating except exit
  • Cookie-only impersonation JWT (not returned to JS / sessionStorage)
  • Stable `jti` preserved across `/me` + `/refresh`; blacklisted on exit / force-end
  • Suspended/inactive users cannot be impersonated
  • 1-hour impersonation token TTL
```

---

## Public auth / email abuse controls

```text
PUBLIC MAIL HARDENING
-----------------------------------------------------------------------------
  • Local email quality gate (api/lib/emailQuality.ts): denylist + MX/A/AAAA
    required before register and contact form sends
  • Register rolls back orphaned user/org rows if verification SMTP fails
  • FraudLabsPro registration and payment screens fail CLOSED when enabled +
    upstream down (fail-closed screens do not persist an IP block)
  • Per-IP + per-email rate limits on register / forgot-password / resend
```

---

## API Key Security

```text
API KEY SECURITY
-----------------------------------------------------------------------------
  • User-scoped API keys with SHA-256 hashed storage
  • Plain text shown only once at creation
  • API Key Rotation: Users can rotate active keys (POST /api/auth/api-keys/:id/rotate)
    to immediately invalidate the old token and generate a new key while retaining metadata.
    See [API Key Rotation](features/api-key-rotation.md).
  • Granular permission JSONB per key — enforced server-side when non-empty
    (`enforceApiKeyRoutePermissions` after `authenticateApiKey`); empty/`{}`
    retains full customer access for legacy keys
  • Suspended or unverified owners cannot authenticate via API key
  • Key isolation is application-layer (owner/user_id scoping in
    list/create/delete/rotate handlers) — not PostgreSQL RLS
  • Bearer token authentication via middleware
  • API key requests count against user's rate limit quota
  • API keys cannot access `/api/admin/*`
```

---

## CSRF Protection

```text
CSRF PROTECTION
-----------------------------------------------------------------------------
  • CSRF token middleware (csrfProtection.ts) applied to /api routes
  • Double-submit cookie pattern
  • Tokens validated on state-changing requests (POST, PUT, DELETE, PATCH)
  • HMAC-SHA256 signed tokens with 2-hour TTL
  • Bearer/API-key auth bypasses CSRF (machine-to-machine safe)
  • Shadow mode for non-production testing
```

---

## Request Security

```text
REQUEST SECURITY
-----------------------------------------------------------------------------
  • Helmet middleware — security headers (CSP, XSS protection, etc.)
  • CORS — configurable origins
  • Nonce-based Content Security Policy
  • HTTPS enforcement in production (requireHttps.ts)
  • Body parser size limits
  • Input validation via express-validator + custom validation helpers
```

---

## IP Detection & Rate Limiting

```text
IP DETECTION
-----------------------------------------------------------------------------
  • Multi-header IP resolution (ipDetection.ts)
  • Configurable trust proxy settings (TRUST_PROXY env var)
```

---

## Rate Limiting Tiers

| Tier              | Default Max Requests | Window     |
| ----------------- | -------------------- | ---------- |
| **Anonymous**     | 1,000                | 15 minutes |
| **Authenticated** | 5,000                | 15 minutes |
| **Admin**         | 10,000               | 15 minutes |

All tiers are configurable via environment variables. Per-user overrides can be set by admins via the `user_rate_limit_overrides` table.

---

## Fraud Prevention

Layers protect quota and coverage (do not conflate):

```text
LAYER A — fraudGate (FraudLabsPro IP decisions)
-----------------------------------------------------------------------------
  • Earliest Express middleware: allowlist → trusted IP → blocked IP.
  • Trusted/blocked rows live in fraud_ip_decisions (origin manual or
    fraudlabspro). Trusted IPs also skip registration/payment screening.
  • Code: api/middleware/fraudGate.ts, fraudIpDecisionService.ts

LAYER B — FraudLabsPro (register + wallet payment only)
-----------------------------------------------------------------------------
  • Real-time IP reputation screening (v2 POST /order/screen API)
  • Email validation (disposable email detection)
  • Score thresholds + VPN/proxy/Tor flags as defense-in-depth
  • Registration: one screen before account creation (fail-closed)
  • Wallet funding: one screen when creating the PayRam top-up intent (fail-closed);
    capture reuses that recorded decision (legacy orders get one fallback screen)
  • Feedback API (APPROVE / REJECT) trains the FLP model
  • Admin: Security Controls → FraudLabsPro (checks, IP decisions, config)
```

### Support ticket attachments (staff-only)

- Customers cannot upload files on tickets (paste logs as text).
- Admins may attach files of **any** type (PDFs, archives, logs, binaries, etc.)
  via the permissive `adminAttachmentUpload` middleware — the strict MIME
  allowlist, magic-byte, EXIF-strip, decompression-bomb + polyglot guards that
  gate customer uploads are intentionally bypassed for staff-trusted uploads.
  Stored as `admin-trusted` / downloadable immediately. Files are MD5-hashed
  for integrity/dedup; there is no cloud malware-scan step (the `malware_scan_events`
  audit table was dropped in migration 113).

**Critical deploy gate (real client IPs):**
`fraudGate` must see the real client IP, not the reverse-proxy IP, so set
`TRUST_PROXY` to the number of trusted reverse-proxy hops in front of the app.
Verify a known client IP resolves correctly in logs before relying on IP decisions.
In-app blocking is `fraud_ip_decisions` via `fraudGate`.

### Source-level enforcement (`fraudGate`)

Permanent IP decisions (trusted and blocked) run at
the earliest Express middleware. Blocked users see `/blocked`. Order of checks
(matches `api/middleware/fraudGate.ts`):

1. **Allowlisted paths** — `/api/health`, `/api/site-status`, `/api/theme`,
   `/blocked`, `/maintenance`, static assets only. **Plus GET-only public
   reads** like `/api/contact/config` and `/api/pricing/fx`. Prefix
   `/api/platform/agent` is
   allowlisted so Linode IPs can enroll/bootstrap (device-token auth, not
   the browser cookie). `POST /api/platform/github/webhook` is HMAC-only and
   POST-allowlisted, as is the `/api/platform/deploy/` prefix (per-app secret
   deploy tokens, used by hosted CI runners). The contact-form submit
   (`POST /api/contact`) is **not**
   allowlisted. **Login is not exempt** (operators should keep a trusted IP for
   recovery).

2. **Trusted IP decisions** (`fraud_ip_decisions`, `decision='trusted'`) — always
   pass fraudGate and skip FLP HTTP screening. FLP automation cannot overwrite trust.

3. **Blocked IP decisions** (`fraud_ip_decisions`, `decision='blocked'`)
   — FLP reject and manual admin decisions reject with `fraud_blocked`.

**FraudLabsPro is not in this gate** — it runs only on register + wallet payment
routes. On reject, `fraudIpDecisionService.persistFlpBlock` writes a blocked
decision (`origin='fraudlabspro'`) so later requests are gate-blocked without
spending more FLP checks. That write never overwrites an existing trusted row.

Reject shape:

- API clients → `403 { code:'fraud_blocked', reason, message }`
- Browsers → `302 /blocked?reason=<encoded>`
- SPA `apiClient` interceptor routes `fraud_blocked` to `/blocked`

**Payment screening** blocks PayRam top-up creation when a recorded or fallback screen is
blocked; the wallet is never credited. Registration and payment screens both
fail closed when FLP is enabled and upstream is down. Fail-closed screens do
not persist an IP block.

### Admin review (Security Controls → FraudLabsPro)

`POST /api/admin/fraud-checks/:id/review` with `{ action, reason }`:

- **Allow** — sets the check to allowed and deletes only the linked
  `origin='fraudlabspro'` blocked row for that check id.
- **Block** — writes/refreshes a linked FLP block. Returns `409 trusted_ip_conflict`
  instead of overwriting an existing trusted decision.
- **Trust IP** — writes a manual trusted decision (the only path besides IP
  Decisions CRUD that can change trust).

Reviews update `reviewed_by` / `reviewed_at` / `review_reason`, activity logs,
the decision cache, and FLP `APPROVE`/`REJECT` feedback together. Manual
trusted/blocked CRUD lives at `/api/admin/fraud-checks/ip-decisions`.

> **Note on "source":** no WAF in this app repo — "source" means earliest Express
> middleware after body parsing.

---

## Organization Isolation

```text
ORGANIZATION ISOLATION
-----------------------------------------------------------------------------
  • Multi-tenant isolation is application-layer only — not PostgreSQL RLS
  • All resource queries MUST be scoped by organization_id
  • requireOrganization + membership checks gate access before handlers run
  • Permission-gated access via organization roles (19 granular permissions)
  • Hosting feature gating middleware (hosting.ts) — routes only available when hosting is enabled

  Note: Migrations 001/048/057/064 once enabled RLS on billing, egress,
  hosting, wallets, and user_api_keys. Migration 089 disabled RLS and
  dropped those policies so Enhance non-owner backup / pg_dump works
  (table owners bypass RLS; non-owner dump roles hit empty/filtered
  result sets). Do not reintroduce RLS without a non-owner app DB role,
  FORCE ROW LEVEL SECURITY, session GUCs set on every connection, and a
  backup strategy that is compatible with the policies.
```

---

## Access Control Details

```text
ACCESS CONTROL DETAILS
-----------------------------------------------------------------------------
Support Ticket Access
  • tickets_view, tickets_create, tickets_manage permissions gate ticket operations
  • Org-scoped queries ensure users only see tickets for their organization

Blog Authorization
  • Blog admin routes require user.role === 'admin'
  • Public blog routes are unauthenticated but filtered to published posts only

Platform Maintenance Auth
  • Maintenance mode toggle requires admin role
  • MaintenanceGuard frontend component blocks non-admins
  • Optional bypass code allows access to blog and login pages during maintenance

Egress Credit Refunds
  • Users can only refund credits belonging to their own organization
  • Org-scoped validation before any refund operation
```

---

## Hosting Security

```text
HOSTING SECURITY
-----------------------------------------------------------------------------
  • Enhance API communication over HTTPS
  • Provider token encryption at rest (AES-256 via ENCRYPTION_KEY)
  • normalizeProviderToken() usage for safe token handling
  • Customer org isolation — each org gets its own Enhance customer org
```

---

## VPS Rescue Mode (credential handling)

```text
VPS RESCUE MODE SECURITY
-----------------------------------------------------------------------------
  • Rescue SSH keypair is generated and encrypted at rest (api/lib/rescueKey.ts)
    using ENCRYPTION_KEY (AES-256), the same key rotation story as provider
    tokens and SSH credentials.
  • Rescue entry boots the instance into an isolated recovery profile via the
    provider; the normal boot disk is not modified.
  • Optional root password reset is performed through the provider API
    (resetDiskPassword equivalent), never logged in plaintext.
  • Rescue exit reboots back to the normal profile; the rescue keypair is
    single-use per session.
  • Access is gated by the standard vps_manage permission + org scoping
    (resolveVpsContext), same as disks/volumes.
```

---

## App Platform firewall & deploy hardening

```text
APP PLATFORM HARDENING
-----------------------------------------------------------------------------
  • Inbound TCP 22 is pinned on every App Platform firewall mutation
    (create/replace/add/remove rule in api/routes/platform/firewalls.ts) —
    the agent-watchdog rescue path SSHes in on 22 to restart a silent agent,
    so removing it returns 400. VPS firewalls stay fully customer-controlled.
  • Deploy-webhook and manual-deploy gitSha values are validated as 7–64 char
    hex commit SHAs in enqueueDeploy, and the agent re-checks before
    `git fetch origin <sha>` — a leading-`--` value would be parsed by git
    as an option (e.g. --upload-pack=<cmd> executes at fetch time).
  • The agent validates every appId against a strict charset before any
    path.join (appDir/assertAppId in agent/src/index.ts) so no future
    payload producer can turn an id into a path traversal.
  • Deploy-webhook token hashes are stripped from all app API responses
    (omitEnvEnc) alongside env_enc; the hash is write-only.
```
