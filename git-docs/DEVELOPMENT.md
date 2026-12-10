# Development Setup

Prerequisites, environment configuration, quick start, and development commands.

> **Back to**: [Docs index](README.md)

---

## Prerequisites

| Requirement    | Version | Notes                                 |
| -------------- | ------- | ------------------------------------- |
| **Node.js**    | 22.23.1 | See `.nvmrc`                          |
| **npm**        | 12+     | See `packageManager` in package.json  |
| **PostgreSQL** | 12+     | Local or cloud (Neon, Supabase, etc.), or `docker compose -f docker-compose.dev.yml up -d` (localhost Postgres 17 + Redis) |
| **Git**        | Latest  | For cloning                           |

---

## Required API Keys

| Service                                                       | Purpose                   | Where to Get                                                    |
| ------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------- |
| **Linode API Token**                                          | VPS infrastructure        | [Linode Cloud Manager](https://cloud.linode.com/profile/tokens) |
| **PayRam API Key** *(required for payments)*                  | Payment processing        | PayRam dashboard (Project → API Keys)                           |
| **Resend API Key** *(at least one email provider required)*   | Email delivery            | [Resend Dashboard](https://resend.com/)                         |
| **SMTP Credentials** *(at least one email provider required)* | Email delivery (fallback) | Your SMTP provider                                              |

---

## Quick Start

```bash
# 1. Clone and install
git clone https://github.com/gvps-cloud/skypanelv2.git
cd skypanelv2
npm install

# 2. Configure environment
cp .env.example .env
node scripts/generate-ssh-secret.js      # Generates SSH_CRED_SECRET
node scripts/generate-encryption-key.js  # Generates ENCRYPTION_KEY

# 3. Edit .env with your values (see below)

# 4. Setup database (SAFE — apply pending migrations only; never reset)
node scripts/run-migration.js
npm run seed:admin
node scripts/seed-branding.js

# 5. Start development
npm run dev            # Frontend (5173) + Backend (3001)
```

> **Runtime flag — `STARTUP_SIDE_EFFECTS_ENABLED` (master switch for background machinery).**
> Gates everything that runs on its own after boot: the automation catalog
> (`automationService` — hourly billing, resize polls, changelog, panel backup,
> metrics persistence), the provisioning-queue worker
> (`provisioning_jobs`, SKIP LOCKED + backoff), PG `LISTEN/NOTIFY` notification
> listeners, the outbound email notification queue worker (`notificationQueueService`, B3),
> email/Discord/Slack webhook dispatchers, and
> startup seeding.
>
> - **Local development → `false` (recommended).** API-only boots: routes and the frontend
>   work normally, but nothing bills against your dev database and no background job fires.
> - **Production → `true` (REQUIRED).** A live server booted with `false` stays
>   healthy-looking while silently stopping all billing and notifications — wallets never
>   debit and suspended-resource auto-resume never runs. Verify on the server with
>   `grep STARTUP_SIDE_EFFECTS_ENABLED .env`; both example templates ship `true`.
>
> Real environment variables beat `.env` (standard dotenv precedence), so a one-off
> `STARTUP_SIDE_EFFECTS_ENABLED=false npm run dev` also works without editing the file.

> **⛔ Database resets are FORBIDDEN — never run one, in any environment.** A reset destroys all production/staging/dev data permanently. The following are banned commands and must never be executed, suggested, or run as part of a script: `npm run db:fresh`, `npm run db:reset`, `npm run db:reset:confirm`, `node scripts/reset-database.js` (with or without `--confirm`), and any raw `DROP DATABASE`, `DROP TABLE`, or `TRUNCATE` statement against a real database. The only safe DB operations are: `node scripts/run-migration.js` (apply pending migrations), `npm run seed:admin` (create the default admin user), and `node scripts/seed-branding.js` (apply branding to content). Schema changes go through **new append-only migrations** in `migrations/`, never by editing or resetting existing ones.
---

## Essential Environment Variables

```bash
# Database (required)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/skypanelv2

# Security (required)
JWT_SECRET=your-super-secret-jwt-key-min-32-chars
SSH_CRED_SECRET=<generated-by-script>
ENCRYPTION_KEY=your-32-character-encryption-key

# PayRam (required for payments — self-hosted instance)
PAYRAM_BASE_URL=https://pay.example.com
PAYRAM_API_KEY=your-payram-api-key

# Server URL (required for PayRam checkout return redirects)
CLIENT_URL=http://localhost:5173

# Linode (required for VPS): NOT an env var — add the API token as a provider
# at /admin/compute/providers (stored encrypted in service_providers).

# Enhance Web Hosting (optional)
ENHANCE_ENABLED=false
ENHANCE_API_URL=https://panel.yourdomain.com   # Domain only — no /api suffix, the app adds it automatically
ENHANCE_MASTER_ORG_ID=your-master-org-id
ENHANCE_API_KEY=your-token-here                # Raw token only — do NOT include the "Bearer " prefix
ENHANCE_DEFAULT_SERVER_GROUP_ID=default-server-group

# FraudLabsPro Anti-Fraud (optional)
FRAUDLABSPRO_ENABLED=false
FRAUDLABSPRO_API_KEY=your-api-key
FRAUDLABSPRO_REJECT_SCORE=80
FRAUDLABSPRO_REJECT_VPN=true
FRAUDLABSPRO_REJECT_PROXY=true
FRAUDLABSPRO_REJECT_TOR=true
FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL=true

# App fraud screening is FraudLabsPro at register + wallet order create only.
# Capture reuses the create-payment check. Trusted IPs live in fraud_ip_decisions.

# Maintenance mode is managed via platform settings API, not env vars

# Branding
VITE_COMPANY_NAME=YourBrand
COMPANY_NAME=YourBrand
COMPANY_BRAND_NAME=YourBrand

# Networking — optional seed for VPS PTR + App Platform hostnames.
# After first boot, Admin → Networking or App Platform → Health is the live value.
RDNS_BASE_DOMAIN=ip.rev.yourdomain.com

# Linode tags (optional). APP_PLATFORM_TAG does not name the agent unit
# (that is hardcoded gvpscloud-agent).
# VPS_TAG=skypanelv2
# APP_PLATFORM_TAG=skypanel-app-platform

# App Platform GitHub App — optional seeds. Prefer Admin → App Platform → Health.
# GITHUB_APP_ID=
# GITHUB_APP_SLUG=
# GITHUB_APP_PRIVATE_KEY=
# GITHUB_APP_WEBHOOK_SECRET=

# Default Admin Seed (optional, used by scripts/create-test-admin.js)
# DEFAULT_ADMIN_EMAIL=admin@yourdomain.com
# DEFAULT_ADMIN_PASSWORD=ChangeMeImmediately
```

> **Branding**: After setting the env vars above, run `node scripts/seed-branding.js` to update the database with your brand name in documentation articles, FAQ items, contact methods, and networking config. Migrations use generic placeholders; this script replaces them with your configured values.
>
> For the complete environment variable reference, see [`repo-docs/ENVIRONMENT_VARIABLES.md`](../repo-docs/ENVIRONMENT_VARIABLES.md) and [`.env.example`](../.env.example).
>
> **App Platform**: `npm run agent:build` (also part of `prebuild`) writes `agent/dist/agent.mjs`. Without it, enroll returns 503. Enable the product on Feature Toggles after setting a real rDNS zone on **Admin → Networking** (Health is read-only) and optionally the GitHub App on **Admin → App Platform → Health**. `CLIENT_URL` must be a public origin for provision. The host unit is hardcoded `gvpscloud-agent`; `APP_PLATFORM_TAG` only tags the Linode. Full design: [`features/app-platform.md`](./features/app-platform.md).

> **PayRam Return URLs**: PayRam's hosted checkout returns the customer to your site after payment. The return URLs are derived from `CLIENT_URL`:
>
> | Redirect | URL |
> | -------- | --- |
> | **Success** | `{CLIENT_URL}/billing/payment/success` |
> | **Cancel** | `{CLIENT_URL}/billing/payment/cancel` |
>
> Both routes are defined in `src/App.tsx` as protected routes. In production, set `CLIENT_URL` to your public domain (e.g., `https://panel.yourdomain.com`). For end-to-end testing without real money, see [`payram-testnet-testing.md`](./payram-testnet-testing.md).

---

## Icons & Logo

The site icon and logo are sourced from a single file: **`public/favicon.svg`**. This SVG is used everywhere:

| Usage                  | Location                                               |
| ---------------------- | ------------------------------------------------------ |
| Browser tab favicon    | `index.html` → `<link rel="icon" href="/favicon.svg">` |
| Public navbar logo     | `src/components/site/SiteTopBar.tsx` → `<Logo>`        |
| Dashboard sidebar logo | `src/components/AppSidebar.tsx` → `<Logo>`             |
| Footer logo            | `src/components/MarketingFooter.tsx` → `<Logo>`        |

The `Logo` component (`src/components/Logo.tsx`) renders the admin-uploaded logo from theme settings (`branding.logoUrl`) when one is set, and falls back to a `/favicon.svg` mask otherwise (also used if the uploaded image fails to load), so all surfaces stay in sync automatically.

**To change the icon:**

1. Replace `public/favicon.svg` with your new SVG
2. Regenerate raster icons using [realfavicongenerator.net](https://realfavicongenerator.net/) — upload your SVG and download the full icon package
3. Place the generated files in `public/` (`favicon.ico`, `favicon-96x96.png`, `apple-touch-icon.png`, etc.)

---

## Admin Credentials

Operational admin scripts require explicit `DEFAULT_ADMIN_EMAIL` and
`DEFAULT_ADMIN_PASSWORD` values set in `.env`; they do not use fallback
credentials. The test-only `create-test-admin.js` helper retains its local
defaults for isolated development databases.

| Field    | Required value |
| -------- | -------------- |
| Email    | Your admin email |
| Password | A strong unique password |

---

## Development Commands

```bash
# --- Development -----------------------------------------------
npm run dev              # Start frontend + backend concurrently
npm run dev-up           # Kill ports first, then start dev
npm run client:dev       # Frontend only (Vite on :5173)
npm run server:dev       # Backend only (Express on :3001)

# --- Database (SAFE only — never db:fresh / db:reset) -----------
node scripts/run-migration.js   # Apply pending migrations only
DEFAULT_ADMIN_EMAIL=admin@yourdomain.com DEFAULT_ADMIN_PASSWORD='choose-a-strong-password' npm run seed:admin
node scripts/seed-branding.js   # Apply .env branding to DB content

# --- Quality ----------------------------------------------------
npm run check            # TypeScript type checking
npm run lint             # ESLint validation
npm run build            # TypeScript check + Vite production build
npm run verify:env       # Verify all required environment variables

# --- API Docs ---------------------------------------------------
npm run docs:api:sync    # Sync API docs manifest (auto-runs on dev/build)
npm run docs:api:audit   # Audit API documentation coverage

# --- Production -------------------------------------------------
npm run build            # Build for production
npm run start            # Start production API server
npm run pm2:start        # Build and start with PM2
npm run pm2:reload       # Graceful PM2 reload
npm run pm2:stop         # Stop PM2 processes
npm run pm2:list         # List PM2 processes

# --- Utilities --------------------------------------------------
npm run kill-ports       # Kill processes on 3001, 5173, 8000
```
