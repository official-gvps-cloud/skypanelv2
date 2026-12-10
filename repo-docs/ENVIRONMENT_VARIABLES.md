# Environment Variables Reference

This document provides a comprehensive reference for all environment variables used in SkyPanelV2.

## Core Application Settings

### Basic Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NODE_ENV` | No | `development` | Application environment (`development`, `production`, `test`) |
| `PORT` | No | `3001` | Port for the Express.js backend server |
| `CLIENT_URL` | **Yes in production** | `http://localhost:5173` | Frontend application URL for CORS, email links, and PayRam checkout return URLs. **Production:** `validateConfig()` refuses to boot if unset or shorter than 10 characters. Never derived from request `Origin` / `X-Forwarded-Host` (`api/lib/clientBaseUrl.ts`). |
| `HOST` | No | - | Bind address for the API server (`api/server.ts:75`). Unset keeps Node's default outside Docker; `IN_DOCKER` defaults to `0.0.0.0` so Caddy on the mesh can reach `:3001`. |
| `HTML_IN_CANVAS_ORIGIN_TRIAL` | No | empty | Chrome origin-trial token that enables the experimental HTML-in-Canvas API for visitors on `CLIENT_URL` without `chrome://flags`. Formerly used by the homepage Particle Scroll (`src/components/canvasui/ParticleScroll.tsx`), which was removed and replaced by a plain overflow scroller; nothing in `src/` currently consumes the trial, but the injection plumbing below remains. Register the exact public origin at [Chrome Origin Trials](https://developer.chrome.org/origintrials/) (trial: **HTML-in-Canvas**, Chrome 148–150). Express injects `<meta http-equiv="origin-trial">` and an `Origin-Trial` header from `api/app.ts`. Vite injects the same meta in local `npm run dev` so a localhost token works without flags. Token is origin-bound and expires with the trial; rotate by changing the env var (no frontend rebuild). |
| `STARTUP_SIDE_EFFECTS_ENABLED` | No | `true` | **Master switch for background machinery**: hourly billing crons (VPS, volumes, egress transfer, reserved IPs, hosting subscriptions), PG `LISTEN/NOTIFY` notification listeners, email/Discord/Slack webhook dispatchers, and startup seeding. **Development: `false` recommended** — API-only boots, nothing bills against your dev database. **Production: MUST be `true`** — a live server booted with `false` stays healthy-looking while silently stopping all billing and notifications. Verify with `grep STARTUP_SIDE_EFFECTS_ENABLED .env`. Real environment variables beat `.env`, so one-off overrides like `STARTUP_SIDE_EFFECTS_ENABLED=false npm run dev` work. See `git-docs/DEVELOPMENT.md`. |
| `JWT_SECRET` | **Yes** | - | Secret key for JWT token signing (use strong random string) |
| `JWT_EXPIRES_IN` | No | `24h` | JWT + auth-cookie lifetime (e.g., `24h`, `12h`, `7d`, `3600s`). Sliding: `GET /api/auth/me` and `POST /api/auth/refresh` re-sign a full new lifetime while preserving `jti`. Cookie `maxAge` is derived from this value. Production recommendation: `24h` or `12h`; revoke stolen devices via Settings → Sessions (see `git-docs/SECURITY.md`). |

### Security & Encryption

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SSH_CRED_SECRET` | **Yes** | - | 32+ character key for encrypting SSH credentials, TOTP seeds (and Discord webhook URLs unless `WEBHOOK_URL_SECRET` is set) |
| `ENCRYPTION_KEY` | **Yes in production** | - | Validated at boot by `validateConfig()` (`api/config/index.ts`) — production refuses to start if missing, under 32 characters, or a placeholder — and by `scripts/verify-env.js`; written by `scripts/generate-encryption-key.js`. Not used for encryption itself; actual encryption uses `SSH_CRED_SECRET` / `PROVIDER_TOKEN_SECRET` (`api/lib/crypto.ts`). |
| `PROVIDER_TOKEN_SECRET` | Recommended | falls back to `SSH_CRED_SECRET` | 32+ char key dedicated to encrypting provider API tokens (`service_providers`, managed at `/admin/compute/providers`). All provider-token encrypt/decrypt call sites use the `'provider'` key type; rows previously encrypted under `SSH_CRED_SECRET` are transparently re-encrypted on first read (`api/lib/providerTokens.ts`). Rotate with `PROVIDER_TOKEN_SECRET_PREVIOUS` for zero downtime. |
| `WEBHOOK_URL_SECRET` | No | falls back to `SSH_CRED_SECRET` | 32+ char key for encrypting Discord webhook URLs at rest. Falls back to `SSH_CRED_SECRET` so Discord webhooks work out of the box; set a dedicated value to rotate it independently of provider tokens (`WEBHOOK_URL_SECRET_PREVIOUS` supports key rotation) |
| `ALLOW_LEGACY_PLAINTEXT_SECRETS` | No | `false` in production; `true` otherwise | Controls fail-open for `decryptSecret` when a stored value is not a valid AES-GCM payload (non-JSON / incomplete GCM fields). **Production defaults to fail closed** (`Cannot decrypt secret: not a valid encrypted payload`). Set `true`/`1`/`yes` only during migration of legacy plaintext-at-rest secrets; set `false`/`0`/`no` to force fail-closed in non-production. Read by `api/lib/crypto.ts`. |
| `TRUST_PROXY` | No | `false` | Proxy trust for proper client-IP detection from `X-Forwarded-For`. **Default `false`** — the app trusts only loopback, RFC1918, and link-local IPs unless you opt in. Set to `true` (trust the whole chain), a number of hops (e.g. `1`), or an IP/subnet to opt in. In production, set this to match the number of trusted reverse-proxy hops in front of the app. |

**Security Notes:**
- Generate `SSH_CRED_SECRET` using: `node scripts/generate-ssh-secret.js`
- Use cryptographically secure random strings for all secrets
- Rotate secrets regularly in production environments
- Prefer encrypting all secrets at rest; do not leave `ALLOW_LEGACY_PLAINTEXT_SECRETS=true` set in production once migration is complete

### CSRF & CORS Hardening

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `CSRF_ENFORCE` | No | `true` | Enforce CSRF token validation on state-changing requests. **Refused in production** — if `CSRF_ENFORCE=false` is set under `NODE_ENV=production`, the app logs an error and exits at startup. Set `false` only transiently for local development. |
| `CSRF_SHADOW_MODE` | No | `false` | When `true` (and enforcement is on), log CSRF validation failures instead of rejecting the request. Useful for staged rollout/validation without breaking sessions. |
| `CORS_ORIGINS` | No | falls back to `CLIENT_URL` | Comma-separated list of allowed frontend origins for API CORS, e.g. `https://gvps.cloud,https://app.gvps.cloud`. `CLIENT_URL` is always added to the allowlist automatically. |

### Linode Lish Host-Key Pinning (rescue-mode hardening)

Pins the SSH host keys presented by the Linode Lish gateway so the SSH bridge cannot be silently MITM'd during rescue-mode bootstrapping.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LISH_HOST_KEYS` | No | - | JSON array of `{ host, keyType, fingerprint }` entries for the Lish gateway. Invalid JSON is logged and ignored. |
| `LISH_HOST_KEYS_REQUIRED` | No | `false` | When `true`, refuse LISH connections if `LISH_HOST_KEYS` is empty or none match. Hardens production at the cost of requiring the keys to be configured. |

### Admin Seed Credentials

Used by the admin-seed script (`npm run seed:admin` → `scripts/ensure-admin-user.js`).
Both values are required whenever an operational admin script is run; there are no
fallback credentials.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DEFAULT_ADMIN_EMAIL` | Yes when seeding | - | Admin email address to seed or inspect |
| `DEFAULT_ADMIN_PASSWORD` | Yes when seeding | - | Admin password to hash or verify |

## Database & Caching Configuration

### PostgreSQL

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DATABASE_URL` | **Yes** | - | PostgreSQL connection string |
| `DB_SSL_REJECT_UNAUTHORIZED` | No | `true` | Only used when PostgreSQL SSL is enabled; set to `false` only for trusted self-signed/internal certificates |
| `DB_CONNECTION_TIMEOUT_MS` | No | `10000` | Milliseconds the app pool waits to acquire a connection before failing. Raise this if `DATABASE_URL` points at a remote/higher-latency host (e.g. EasyPanel) and you see `timeout exceeded when trying to connect` on startup. |

**Examples:**
```bash
# Local PostgreSQL
DATABASE_URL=postgresql://postgres:password@localhost:5432/skypanelv2

# Neon.tech (cloud PostgreSQL)
DATABASE_URL=postgresql://username:password@ep-example-123456.us-east-1.aws.neon.tech/skypanelv2?sslmode=require

# Other cloud providers
DATABASE_URL=postgresql://user:pass@host:5432/dbname?sslmode=require

# EasyPanel / private-network Postgres without TLS
DATABASE_URL=postgresql://user:pass@host:5432/dbname?sslmode=disable
```

**SSL behavior notes:**
- If `DATABASE_URL` includes `?sslmode=disable`, the app and maintenance scripts keep PostgreSQL SSL disabled even in production.
- If `DATABASE_URL` includes `?sslmode=require` (or another SSL mode), the app enables SSL automatically.
- `DB_SSL_REJECT_UNAUTHORIZED=false` is only relevant when SSL is enabled and you intentionally trust a self-signed or private CA certificate.

### Redis (Optional)

Used for rate limiting and token blacklisting/brute force protection.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `REDIS_URL` | **Yes in production** | - | Redis connection URL for token blacklist (logout / session revoke), distributed rate limits, and support-chat server transcripts. No default — when unset outside production, Redis-backed features degrade to in-memory fallbacks (token blacklist, rate-limit buckets). `validateConfig()` refuses to boot in production when unset. `REDIS_URI` is accepted as an alias. |
| `REDIS_URI` | No | falls back to `REDIS_URL` | Alternative name for the Redis connection URL. Either variable works. |
| `REDIS_PASSWORD` | No | - | Redis authentication password |

## Branding & UI Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `COMPANY_NAME` | No | `SkyPanelV2` | Company name displayed in the backend. A hyphenated `COMPANY-NAME` variable takes highest precedence, then `COMPANY_NAME`, then `VITE_COMPANY_NAME` (`api/config/index.ts:608`) |
| `VITE_COMPANY_NAME` | No | `SkyPanelV2` | Company name displayed in the frontend |
| `COMPANY_BRAND_NAME` | No | `SkyPanelV2` | Brand name used in marketing materials |
| `COMPANY_LOGO_URL` | No | - | Optional URL to a custom logo asset for branding |

**Note:** Frontend variables must be prefixed with `VITE_` to be accessible in the React application.

## Payment Integration

### PayRam Crypto Configuration

Self-hosted, non-custodial PayRam processor (see `repo-docs/payram/` for the full API docs). The webhook endpoint is `POST /api/payments/payram/webhook` — register it in the PayRam dashboard under Settings → Webhook.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PAYRAM_BASE_URL` | **Yes** | - | Your PayRam instance URL (the dashboard address, `https://` in production) |
| `PAYRAM_API_KEY` | **Yes** | - | Project API key from the PayRam dashboard (Project → API Keys). Also keys the webhook HMAC signature |
| `PAYRAM_MIN_TOPUP_USD` | No | `20` | Minimum crypto wallet top-up (also clears the card on-ramp's $12 provider minimum) |
| `PAYRAM_MAX_TOPUP_USD` | No | `500` | Maximum wallet top-up amount accepted by the API |
| `PAYRAM_FIRST_TOPUP_MAX_USD` | No | `250` | Cap for an org's first crypto top-up until one payment clears (0 disables) |
| `RATE_LIMIT_PAYRAM_WEBHOOK_WINDOW_MS` | No | `300000` | PayRam webhook rate-limit window (ms) |
| `RATE_LIMIT_PAYRAM_WEBHOOK_MAX` | No | `120` | Max PayRam webhook requests per IP per window |

**Setup Instructions:**
1. Deploy PayRam on its own server (never the Enhance production box).
2. Generate a project API key in the PayRam dashboard (Project → API Keys).
3. Register the webhook endpoint `https://<your-panel>/api/payments/payram/webhook` in the PayRam dashboard (Settings → Webhook) and mark it active.
4. Point `PAYRAM_BASE_URL` at the instance and set `PAYRAM_API_KEY`.

## Email Configuration

### Email Delivery Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `EMAIL_PROVIDER_PRIORITY` | No | `resend,smtp` | Order of email providers to try |
| `RESEND_API_KEY` | No | - | API key for Resend (if used) |
| `SMTP_HOST` | No | - | SMTP server hostname |
| `SMTP_PORT` | No | `587` | SMTP server port |
| `SMTP_SECURE` | No | `false` | Use SSL/TLS encryption |
| `SMTP_REQUIRE_TLS` | No | `true` | Require STARTTLS |
| `SMTP_USERNAME` | No | - | SMTP username |
| `SMTP_PASSWORD` | No | - | SMTP password |

### Email Addresses

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FROM_EMAIL` | **Yes** | - | Default sender email address |
| `FROM_NAME` | No | `COMPANY_BRAND_NAME` | Default sender name (falls back to `COMPANY_BRAND_NAME` if unset) |
| `CONTACT_FORM_RECIPIENT` | **Yes** | - | Email address for contact form submissions |

## Cloud Provider Integration

### Linode (Required)

The Linode API credential is **not** an environment variable. It is stored
encrypted in the `service_providers` table and managed at
**Admin → Compute → Providers** (`/admin/compute/providers`): add a provider,
paste the token, and press Validate. The panel resolves the active provider's
token at runtime (short cache, invalidated on credential rotation).

**Setup Instructions:**
1. Create the token at https://cloud.linode.com/profile/tokens
2. In the panel, go to **Admin → Compute → Providers**, add a Linode provider with the token, and validate it.

### Linode Lish (Required for built-in SSH console in rescue mode)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LISH_SSH_USERNAME` | No | - | Cloud Manager username that owns the Lish SSH key. Used to bootstrap the recovery environment (start sshd, set a known credential) so the built-in SSH console works. |
| `LISH_SSH_PRIVATE_KEY` | No | - | OpenSSH/PEM private key whose public counterpart is registered in Cloud Manager → Profile → LISH Console Settings. Multi-line values are accepted; do not strip newlines. |

**Setup Instructions:**
1. Generate a dedicated SSH keypair for the platform's Lish use (do not reuse an admin's personal key). Example: `ssh-keygen -t ed25519 -N '' -f ~/.ssh/skypanel-lish`.
2. Log in to the Linode Cloud Manager, open **Profile** → **LISH Console Settings**, and paste the public key into **SSH Public Key**. Optionally enable **Allow key authentication only** to skip the password prompt.
3. Set `LISH_SSH_USERNAME` to the Cloud Manager username and `LISH_SSH_PRIVATE_KEY` to the contents of the private key file (single-line or multi-line — both work).
4. Restart the platform.

**When these are unset**, the rescue route returns `503 rescue.bootstrap_unavailable` and the built-in SSH console will not work during rescue. The customer never sees an upstream provider link — they see a clear platform-side error.

### GitHub (Optional)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GITHUB_TOKEN` | No | - | GitHub Personal Access Token to increase API rate limits for checking application updates |
| `GITHUB_APP_ID` | No | - | Optional seed for the GitHub App ID used by App Platform git deploys. Prefer **Admin → App Platform → Health**; a saved `platform_settings` `github_app` row wins over this env var. |
| `GITHUB_APP_PRIVATE_KEY` | No | - | Optional seed PEM. `\n` escapes are expanded at load time. Admin-saved keys are encrypted in `platform_settings` and take precedence. |
| `GITHUB_APP_WEBHOOK_SECRET` | No | - | Optional seed HMAC secret for `POST /api/platform/github/webhook`. Admin-saved secret (encrypted) takes precedence. |
| `GITHUB_APP_SLUG` | No | - | Optional seed slug for the public install URL. Admin-saved slug takes precedence. Set the App **Setup URL** to `{CLIENT_URL}/app-platform/github/callback`. There is no OAuth client id/secret. |

### OpenCode Zen LLM Gateway (Optional — primary /changelog summaries)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OPENCODE_API_KEY` | No | - | OpenCode Zen API key (Bearer token). Changelog tries OpenCode first when both `OPENCODE_API_KEY` **and** `OPENCODE_MODEL` are set. Get one at https://opencode.ai/zen |
| `OPENCODE_MODEL` | No | - | Model ID to call on the Zen gateway (e.g. `big-pickle`, `deepseek-v4-flash-free`). No hardcoded default — must be set explicitly. Any OpenAI-compatible model from the Zen catalog works. |
| `OPENCODE_BASE_URL` | No | `https://opencode.ai/zen` | Base URL of the OpenCode Zen gateway. Trailing slashes are stripped |
| `CHANGELOG_LLM_CONCURRENCY` | No | `1` | Parallel OpenCode/Z.AI summarization requests per changelog tick (`api/config/index.ts:653`) |
| `CHANGELOG_LLM_DELAY_MS` | No | `750` | Delay between LLM requests, to stay polite to free-tier quotas (`api/config/index.ts:654`) |
| `CHANGELOG_LLM_MAX_PER_TICK` | No | `3` | Max summaries generated per changelog sync tick (`api/config/index.ts:655`) |
| `CHANGELOG_NEW_COMMIT_LIMIT` | No | `5` | Max new commits ingested per changelog sync tick (`api/config/index.ts:656`) |

If OpenCode is unset, errors, rate-limits (429), times out, or returns empty/unusable prose, changelog fails over to the existing `ZAI_*` credentials (same trio as support chat). The support-chat admin toggle does **not** gate this failover. When neither provider is configured, the page uses deterministic conventional-commit parsing.

### Z.AI Support Chat Agent (Optional — live AI support widget)

Uses the **general** Z.AI Chat Completions API (`paas/v4`), not the GLM Coding Plan endpoint. Coding Plan keys/URLs are restricted to officially supported IDE tools.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ZAI_API_KEY` | No* | - | Bearer token from https://z.ai/manage-apikey/apikey-list (platform prepaid key). *Required with URL+model to enable the widget. Also used as the `/changelog` LLM failover. |
| `ZAI_API_URL` | No | `https://api.z.ai/api/paas/v4` | Base URL. Trailing slashes stripped; `/chat/completions` is appended unless already present. **Do not** use `https://api.z.ai/api/coding/paas/v4` for this product feature. |
| `ZAI_MODEL` | No* | - | Model id (lowercase), e.g. `glm-5.2`, `glm-5.1`, `glm-4.7`. *Required with key+URL to enable. |

> The support chat widget is toggled on/off from the admin Product Availability panel (`/admin#feature-toggles`), not via an env var. The `ZAI_*` credentials above are the hard gate (they must be set before the runtime toggle can be enabled). Changelog summarization reuses these credentials as an OpenCode failover regardless of that toggle.

### Enhance Shared Hosting (Required when hosting is enabled)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ENHANCE_ENABLED` | No | `false` | Master toggle for the shared-hosting product surface. |
| `ENHANCE_API_URL` | **Yes** | - | Base URL of your Enhance panel — domain only, e.g. `https://panel.yourdomain.com`. **Do not** append `/api`; the application adds that prefix automatically. |
| `ENHANCE_MASTER_ORG_ID` | **Yes** | - | Enhance organization ID that owns the plans and customers. |
| `ENHANCE_API_KEY` | **Yes** | - | Raw API token — **do not** include the `Bearer ` prefix (the application prepends it). |
| `ENHANCE_DEFAULT_SERVER_GROUP_ID` | No | - | **Fallback only.** Server group sent to Enhance when the customer picks no region at checkout. When unset and no region is chosen, no `serverGroupId` is sent and Enhance applies its own plan-level defaults. See [`enhance-integration.md`](./enhance-integration.md#server-group-region-placement). |


## Rate Limiting Configuration

### Anonymous Users (Unauthenticated)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_ANONYMOUS_WINDOW_MS` | No | `900000` | Time window in milliseconds (15 minutes) |
| `RATE_LIMIT_ANONYMOUS_MAX` | No | `1000` | Maximum requests per window |

### Ticket Attachment Uploads

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_TICKET_ATTACHMENT_WINDOW_MS` | No | `3600000` | Time window in milliseconds (1 hour) — `api/config/index.ts:466` |
| `RATE_LIMIT_TICKET_ATTACHMENT_MAX` | No | `20` | Maximum attachment uploads per window — `api/config/index.ts:470` |
| `RATE_LIMIT_TICKET_ATTACHMENT_SKIP_IN_DEV` | No | `false` | Bypass the attachment limiter outside production — `api/config/index.ts:474` |

### Authenticated Users

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_AUTHENTICATED_WINDOW_MS` | No | `900000` | Time window in milliseconds (15 minutes) |
| `RATE_LIMIT_AUTHENTICATED_MAX` | No | `5000` | Maximum requests per window |

### Admin Users

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_ADMIN_WINDOW_MS` | No | `900000` | Time window in milliseconds (15 minutes) |
| `RATE_LIMIT_ADMIN_MAX` | No | `10000` | Maximum requests per window |

### Password Reset Rate Limiting

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_PASSWORD_RESET_WINDOW_MS` | No | `3600000` | Time window (1 hour) |
| `RATE_LIMIT_PASSWORD_RESET_MAX` | No | `3` | Max password reset requests per window |
| `RATE_LIMIT_PASSWORD_RESET_SKIP_IN_DEV` | No | `false` | Skip rate limit in development |

### Email Verification Rate Limiting (Signup)

New registrations must verify their email with an 8-digit code before they can
log in. These limiters protect the verify and resend endpoints.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_EMAIL_VERIFY_WINDOW_MS` | No | `900000` | Verify-attempt window (15 min) |
| `RATE_LIMIT_EMAIL_VERIFY_MAX` | No | `5` | Max verify attempts per window per IP |
| `RATE_LIMIT_EMAIL_VERIFY_SKIP_IN_DEV` | No | `false` | Skip verify limiter in development |
| `RATE_LIMIT_EMAIL_VERIFICATION_RESEND_WINDOW_MS` | No | `3600000` | Resend-request window (1 hour) |
| `RATE_LIMIT_EMAIL_VERIFICATION_RESEND_MAX` | No | `3` | Max resend requests per window per IP |
| `RATE_LIMIT_EMAIL_VERIFICATION_RESEND_SKIP_IN_DEV` | No | `false` | Skip resend limiter in development |

### Contact Form Rate Limiting

The public `/api/contact` POST endpoint is anonymous and unauthenticated, so it
is rate-limited per IP to prevent abuse / spam of the mail relay.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_CONTACT_FORM_WINDOW_MS` | No | `3600000` | Time window (1 hour) |
| `RATE_LIMIT_CONTACT_FORM_MAX` | No | `5` | Max contact form submissions per window per IP |
| `RATE_LIMIT_CONTACT_FORM_SKIP_IN_DEV` | No | `false` | Skip contact form limiter in development |

### Support AI Chat Rate Limiting

Public `POST /api/support/chat` (guest + logged-in). Per-IP hourly + daily
budgets; multi-turn chats need headroom vs the contact form, but still bound
anonymous Z.AI abuse. `GET /api/support/chat/status` issues an HttpOnly
anonymous session cookie that `POST /chat` requires.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_SUPPORT_CHAT_WINDOW_MS` | No | `3600000` | Hourly window (1 hour) |
| `RATE_LIMIT_SUPPORT_CHAT_MAX` | No | `15` | Max chat requests per hourly window per IP |
| `RATE_LIMIT_SUPPORT_CHAT_DAILY_WINDOW_MS` | No | `86400000` | Daily budget window (24 hours) |
| `RATE_LIMIT_SUPPORT_CHAT_DAILY_MAX` | No | `50` | Max chat requests per daily window per IP |
| `RATE_LIMIT_SUPPORT_CHAT_SKIP_IN_DEV` | No | `false` | Skip support chat limiters in development |

### Login Rate Limiting

Login attempts are rate-limited; the only env knob is the dev-skip (the
login window/max are set in `api/middleware/rateLimiting.ts`).

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_LOGIN_SKIP_IN_DEV` | No | `true` | Skip login rate limiting in development (`api/config/index.ts:344`) |

### Registration Rate Limiting

The public `/api/auth/register` POST endpoint is anonymous, so it is
rate-limited per IP **and** per normalized email to deter bulk-account /
FLP-quota abuse and rotating-IP email bombing. The IP limiter mirrors the
`RATE_LIMIT_LOGIN_SKIP_IN_DEV` dev-skip pattern.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_REGISTER_WINDOW_MS` | No | `3600000` | Time window (1 hour) |
| `RATE_LIMIT_REGISTER_MAX` | No | `5` | Max registration attempts per window per IP |
| `RATE_LIMIT_REGISTER_EMAIL_MAX` | No | `3` | Max registration attempts per window per email |
| `RATE_LIMIT_AUTH_MAIL_EMAIL_MAX` | No | `3` | Max forgot-password / resend-verification attempts per window per email |
| `RATE_LIMIT_REGISTER_SKIP_IN_DEV` | No | `false` | Skip register limiter in development |

### Deploy Webhook Rate Limiting

Public `POST /api/platform/deploy/:appId` (per-app secret token, used by
hosted CI runners) is rate-limited per IP by `platformDeployWebhookRateLimiter`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RATE_LIMIT_DEPLOY_WEBHOOK_WINDOW_MS` | No | `60000` | Time window (1 minute) — `api/config/index.ts:433` |
| `RATE_LIMIT_DEPLOY_WEBHOOK_MAX` | No | `20` | Max deploy-webhook requests per window per IP — `api/config/index.ts:437` |

## Ticket attachments (env)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `TICKET_ALLOWED_MIME_TYPES` | No | (empty) | Operator MIME allowlist for **customer** uploads — **intersected** with the hard baseline (PNG/JPEG/GIF/TXT). Admins bypass this entirely (any allowed extension). |
| `TICKET_MAX_ATTACHMENTS_PER_TICKET` | No | `25` | Max attachments per ticket. |

## FraudLabs Pro Anti-Fraud Integration

Screens client IPs at **signup** and **payment** (wallet top-up order create;
capture reuses that recorded check) for VPN, proxy, Tor, disposable-email, and
high fraud-score using FraudLabsPro's **v2 POST `/order/screen`** API. Login is
**not** screened by FLP (quota protection). VPN/proxy/Tor flags on register and
payment are FLP's. Trusted IPs skip both `fraudGate` and the FLP HTTP request.

When an FLP screen rejects, the IP is written to `fraud_ip_decisions`
(`decision='blocked'`, `origin='fraudlabspro'`) by `fraudIpDecisionService`.
That write never overwrites an existing trusted row. `fraudGate` then rejects
every subsequent request from that IP at the source — before rate limiting,
auth, or any route handler:

- API clients → `403 { code: 'fraud_blocked', reason }`
- browsers → `302 /blocked?reason=<encoded>`

Blocked responses carry `code: 'fraud_blocked'`; the frontend interceptor
(`src/lib/api.ts`) routes those responses to a dedicated `/blocked` page.
Each FLP screen is recorded in `fraud_checks` for admin review
(Security Controls → FraudLabsPro). Admins clear or trust IPs from that
workspace (Allow / Block / Trust, or IP Decisions CRUD).

For **payments**, a blocked recorded or fallback screen **rejects the top-up
request** before a PayRam checkout session is created — the wallet is never
credited. (With PayPal retired there is no capture-time re-screen; the
create-time screen is the only gate.)

> **Production requirement:** set `FRAUDLABSPRO_ENABLED=true` **and** provide a
> real `FRAUDLABSPRO_API_KEY` for register/payment screening. Defaults leave
> FLP off. When enabled, **registration and payment** screens **fail closed**
> on upstream outage. Fail-closed screens do not persist an IP block.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FRAUDLABSPRO_ENABLED` | No | `false` | Master switch for fraud screening (a configured API key also enables it) |
| `FRAUDLABSPRO_API_KEY` | No | `` | FraudLabs Pro API key (get one at fraudlabspro.com) |
| `FRAUDLABSPRO_REJECT_SCORE` | No | `80` | Fraud score threshold at which a connection is blocked |
| `FRAUDLABSPRO_REJECT_VPN` | No | `true` | Block VPN-detected connections |
| `FRAUDLABSPRO_REJECT_PROXY` | No | `true` | Block proxy-detected connections |
| `FRAUDLABSPRO_REJECT_TOR` | No | `true` | Block Tor-detected connections |
| `FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL` | No | `true` | Block disposable/blacklisted email domains |
| `FRAUD_GATE_FAIL_CLOSED` | No | `true` in [REDACTED], else `false` | When true, `fraudGate` denies (403/blocked) on missing client IP or unexpected gate errors (except health/asset allowlist). Set `false` to keep fail-open for local recovery. |

## Panel backup (B10)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PANEL_BACKUP_ENABLED` | No | `false` | Env-side enable for the panel DB backup scheduler. The Admin → Security → Access toggle also enables it (`platform_settings.security_parity`). Either source can turn it on. |
| `PANEL_BACKUP_DESTINATION` | No | `` | Fallback dump directory or file path when the admin UI field is empty. |
| `PANEL_BACKUP_COMMAND` | No | `` | Optional operator command instead of `pg_dump`. Refused if it looks like DROP/TRUNCATE/DELETE. |
| `PANEL_BACKUP_INTERVAL_MS` | No | `86400000` | Scheduler interval (minimum 60s). First run is delayed 60s after boot. |
| `PANEL_BACKUP_ALLOW_REMOTE` | No | `false` | When false, `panelBackupService` refuses to dump a non-loopback `DATABASE_URL`. Do not enable against a live remote database from this environment. |

## Provisioning queue

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PROVISIONING_WORKER_INTERVAL_MS` | No | `15000` | Background drain interval for due `provisioning_jobs` (minimum 1s). Worker starts only when `STARTUP_SIDE_EFFECTS_ENABLED=true`. |
| `PROVISIONING_RETRY_BASE_MS` | No | `30000` | Base backoff after a failed worker attempt (jittered exponential). |
| `PROVISIONING_RETRY_MAX_MS` | No | `1800000` | Cap on provisioning retry backoff (30 minutes). |

## Notification queue (B3)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NOTIFICATION_QUEUE_WORKER_INTERVAL_MS` | No | `30000` | How often the outbound email worker claims due `notification_queue` rows (minimum 5s). Only runs when `STARTUP_SIDE_EFFECTS_ENABLED` is true. |
| `NOTIFICATION_QUEUE_BATCH_SIZE` | No | `25` | Max rows claimed per tick (`FOR UPDATE SKIP LOCKED`, capped at 100). |
| `NOTIFICATION_QUEUE_STALE_MINUTES` | No | `15` | Reclaim `sending` rows whose lease is older than this (crash recovery). |

## Networking & VPS Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `RDNS_BASE_DOMAIN` | No | `ip.rev.example.com` | Optional seed for VPS reverse DNS **and** App Platform hostnames (`{hyphenated-ipv4}.{zone}`). The same hostname is used as the IPv4 PTR and the SLAAC IPv6 PTR. For the IPv6 PTR to be accepted the zone must also answer AAAA for that name. **Admin → Networking** writes `networking_config.rdns_base_domain`, which wins over this env var. App Platform Health shows the resolved zone read-only (`database` \| `environment` \| `none`). Placeholder values (`ip.rev.example.com`) are treated as unset. Provision **fails closed** until a real zone is configured. |
| `VPS_TAG` | No | `skypanelv2` | Tag applied to all provisioned Linode VPS instances |
| `APP_PLATFORM_TAG` | No | `skypanel-app-platform` | Linode tag on new App Platform instances and their Cloud Firewalls (`api/services/platformProvisionService.ts`, `api/routes/platform/firewalls.ts`). Does **not** name the host agent unit — that is hardcoded `gvpscloud-agent.service` / `Description=gvpscloud-agent`. Already-provisioned Linodes keep whatever tag they were created with. |

## File Upload Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `MAX_FILE_SIZE` | No | `10485760` | Maximum file upload size in bytes (10MB) |
| `UPLOAD_PATH` | No | `./uploads` | Directory for temporary file uploads |

## Monitoring & Analytics (Optional)

### Better Stack (Uptime Monitoring)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BETTERUPTIME_API_KEY` | No | - | Better Stack API key for status monitors |
| `BETTERUPTIME_STATUS_PAGE_ID` | No | - | Better Stack status page ID |

## Platform & Operational

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LOG_LEVEL` | No | - | Log verbosity (e.g. `debug`, `info`, `warn`, `error`). When unset, the app uses its internal default. |
| `MAINTENANCE_CODE` | No | - | Secret code that gates admin-initiated maintenance mode. |
| `AUTO_CREATE_ORG` | No | `true` (non-prod) / `false` (prod) | When `true`, a personal organization is auto-created for new users on signup. Defaults off in production so onboarding is explicit. |

## Environment-Specific Configurations

### Development Environment

```bash
NODE_ENV=development
PORT=3001
CLIENT_URL=http://localhost:5173
PAYRAM_BASE_URL=https://pay.example.com
# TRUST_PROXY is off by default; set true only if developing behind a local proxy
TRUST_PROXY=true
```

### Production Environment

```bash
NODE_ENV=production
PORT=3001
CLIENT_URL=https://your-domain.com
STARTUP_SIDE_EFFECTS_ENABLED=true
PAYRAM_BASE_URL=https://pay.your-domain.com
PAYRAM_API_KEY=<project-api-key>
# Set to the number of trusted reverse-proxy hops in front of the app.
# Default is false (trust only loopback/RFC1918/link-local).
TRUST_PROXY=1
```

### Validation-Only Production Boot

Use this only for local boot verification when you need production-mode startup without kicking off schedulers or other startup side effects:

```bash
NODE_ENV=production
STARTUP_SIDE_EFFECTS_ENABLED=false
PORT=3101
# UI_PORT is not read by anything; the preview port is fixed at 5173 in package.json start:dev
```

### Testing Environment

```bash
NODE_ENV=test
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/skypanelv2_test
```

## Security Best Practices

### Secret Management

1. **Never commit secrets to version control**
2. **Use strong, randomly generated secrets**
3. **Rotate secrets regularly**
4. **Use different secrets for each environment**
5. **Store secrets securely (e.g., AWS Secrets Manager, HashiCorp Vault)**

### Production Checklist

- [ ] Strong `JWT_SECRET` (32+ characters, cryptographically random)
- [ ] Secure `SSH_CRED_SECRET` and `ENCRYPTION_KEY` (and optional `PROVIDER_TOKEN_SECRET` / `WEBHOOK_URL_SECRET` for independent rotation of provider-token and Discord-webhook encryption)
- [ ] PayRam production instance reachable (`PAYRAM_BASE_URL`, `https://`) + project API key set, webhook endpoint registered and active in the PayRam dashboard
- [ ] Proper `TRUST_PROXY` configuration for your infrastructure (a hop count matching your reverse-proxy tier)
- [ ] PostgreSQL SSL/TLS enabled
- [ ] Rate limiting configured appropriately
- [ ] Monitoring and logging enabled

## Troubleshooting

### Common Issues

**Database Connection Fails**
- Verify `DATABASE_URL` format and credentials
- Check network connectivity and firewall rules
- Ensure PostgreSQL is running and accepting connections

**PayRam Crypto Integration Issues**
- Verify `PAYRAM_BASE_URL` is the exact dashboard address (Settings → Site URL in PayRam) and reachable over HTTPS
- Verify the project API key is valid (Project → API Keys in the PayRam dashboard)
- Webhooks not arriving: check the endpoint is registered and **active** under PayRam Settings → Webhook, and that `SEND_WEBHOOK_TO_MERCHANT` is not `false` on the PayRam server
- Signature 401s: the HMAC is keyed with the same `PAYRAM_API_KEY` — both sides must agree after key rotation

**Email Delivery Problems**
- Verify SMTP credentials and settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`)
- Confirm `EMAIL_PROVIDER_PRIORITY` ordering and that `RESEND_API_KEY` is set if Resend is in the chain
- Check firewall rules for SMTP ports

**Rate Limiting Too Restrictive**
- Adjust rate limit values based on usage patterns
- Consider different limits for different user types
- Monitor rate limit hit rates in logs

**Provider API Errors**
- Verify API tokens are valid and have required permissions
- Check API token expiration dates
- Ensure network connectivity to provider APIs

### Validation Scripts

Use these scripts to validate your configuration:

```bash
# Seed / ensure an admin user (requires explicit credentials)
DEFAULT_ADMIN_EMAIL=admin@yourdomain.com DEFAULT_ADMIN_PASSWORD='choose-a-strong-password' \
  npm run seed:admin

# Check admin users
node scripts/check-admin-users.js

# Check platform settings
node scripts/check-platform-settings.js

# Check migration status
node scripts/check-migration.js

# Verify admin status
node scripts/verify-admin-status.js
```

## Migration Notes

### Upgrading from Previous Versions

When upgrading SkyPanelV2, check for new environment variables:

1. Compare your `.env` with the latest `.env.example`
2. Add any missing variables with appropriate values
3. Update deprecated variables as noted in release notes
4. Test configuration with validation scripts

## Additional Variables

Read by the code but easy to miss — grouped here rather than by feature.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ATTACHMENT_BLOCK_DOWNLOAD_WHILE_PENDING` | No | `true` | Block attachment downloads while a malware scan is still pending — `api/config/index.ts:630` |
| `IP_DETECTION_FALLBACK` | No | - | Fallback client IP when detection fails — `api/lib/ipDetection.ts:405` |
| `IN_DOCKER` | No | - | Skips local dotenv loading when set — `api/lib/database.ts:6` |
| `SSH_CRED_SECRET_PREVIOUS` | No | - | Previous SSH credential key, for zero-downtime rotation — `api/lib/crypto.ts:63` |
| `PROVIDER_TOKEN_SECRET_PREVIOUS` | No | - | Previous provider-token key, for zero-downtime rotation — `api/lib/crypto.ts:81` |
| `WEBHOOK_URL_SECRET_PREVIOUS` | No | - | Previous Discord webhook key, for zero-downtime rotation |
| `VITE_API_URL` | No | - | Frontend API base URL (build-time, via `import.meta.env`) |
| `SKYPANEL_API_URL` | No | `http://localhost:3001` | API base URL for the `skypanel` CLI — `cli/lib/config.ts:19` |
| `SKYPANEL_API_TOKEN` | No | - | API token for the `skypanel` CLI — must belong to an admin user |
| `SUPPORT_EMAIL` | No | - | Read by `scripts/seed-branding.js` |

---

### Environment Variable Changes

The variable list above is derived from the live `config` proxy in
[`api/config/index.ts`](../api/config/index.ts). The copy-pasteable template is
[`.env.example`](../.env.example) at the repo root.

> `.env.example` is maintained alongside the live configuration and includes
> runtime, script, and local-tooling variables. `IN_DOCKER` is intentionally
> commented there because Docker sets it automatically. When adding or renaming
> a variable, update `api/config/index.ts`, `.env.example`, the Docker template,
> and this document together.

---

For additional help with environment configuration, see:
- [Main README](../README.md)
- [.env.example](../.env.example)
