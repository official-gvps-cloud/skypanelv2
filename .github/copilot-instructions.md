# Copilot Instructions — SkyPanelV2

> **Canonical source**: [`AGENTS.md`](../AGENTS.md) holds the full coding conventions and repo quirks — if this file and AGENTS.md ever drift, AGENTS.md wins. `CLAUDE.md` is a one-line import of it. Deep prose lives in [`git-docs/`](../git-docs/) and [`repo-docs/`](../repo-docs/).

## What this is

SkyPanelV2 — proprietary full-stack VPS hosting reseller platform (Storm Moran / GVPS Cloud). Three product surfaces in one app:

- **Public Marketing** — `/`, `/pricing`, `/blog` (anonymous)
- **Customer Portal** — `/dashboard`, `/vps/*`, `/volumes`, `/app-platform`, `/billing`, `/tickets`, `/ssh`, `/hosting/*`, `/blocked` (authenticated)
- **Admin Dashboard** — `/admin/*` (admin role)

Stack: React 18 + Vite 6 + TypeScript frontend (`src/`), Express 4 + TypeScript ESM backend (`api/`), PostgreSQL (`migrations/`), PayRam crypto payments, Linode as the default VPS provider, Enhance API for shared hosting.

Revenue model: hourly billing from prepaid org wallets — `Linode base cost + admin markup = customer hourly rate`. Volumes and egress billed hourly on the same wallet. App Platform (dedicated Linode) is monthly-prepaid on the same shared main wallet.

## Commands

```bash
npm run dev           # Vite (:5173) + Express (:3001) concurrently
npm run dev-up        # Kills ports 3001/5173/8000 first, then dev
npm run client:dev    # Vite only
npm run server:dev    # nodemon -> tsx api/server.ts only
npm run start:dev     # Preview a production build locally

npm run check         # tsc --noEmit (type check only)
npm run lint          # ESLint (warnings OK, errors must be fixed)
npm run build         # tsc -b && vite build (prebuild runs gen:openapi + agent:build)

npm test                          # vitest run (all tests under tests/)
npm run test:watch                # vitest watch mode
npm run test:coverage             # vitest run --coverage
npx vitest run tests/unit/fraudGate.test.ts   # single test file
```

Safe DB/content operations (only these):

```bash
node scripts/run-migration.js   # Apply pending migrations only
npm run seed:admin              # Create default admin user
node scripts/seed-branding.js   # Apply .env branding to DB content
```

Other useful scripts: `npm run gen:openapi` (regen OpenAPI spec from routes), `npm run gen:openapi:check`, `npm run agent:build` (required for App Platform enroll), `npm run verify:prod` (check + lint + docs:api:audit + audit:security + verify:env — no tests), `npm run kill-ports`, `npm run pm2:start` / `pm2:reload` (production).

### ⛔ Never run

`npm run db:fresh`, `npm run db:reset`, `npm run db:reset:confirm`, `node scripts/reset-database.js`, or any `DROP DATABASE` / `DROP TABLE` / `TRUNCATE` — these destroy data permanently.

### ⛔ Never do without explicit user approval

Create a branch, commit, push, or open a PR. This is trunk-based: work happens on `main`, the user pushes. When a task is finished, present the diff and **stop**.

## Architecture

```
Browser (React 18 SPA)
  └─ Vite dev (:5173, proxies /api + SSE /notifications/stream)
       └─ TanStack Query + react-router-dom v7
            └─ src/lib/api (apiClient: HttpOnly cookie auth, CSRF, X-Organization-ID)

Express API (:3001) — api/app.ts is the central bottleneck
  ├─ Middleware (in order): fraudGate → smartRateLimit → authenticateApiKey → CSRF → routes
  ├─ Routes — api/routes/** (public routes registered before global-auth ones)
  ├─ Services — api/services/** (business logic; provider adapters in api/services/providers/)
  ├─ Crons — hourly billing, egress enforcement, ticket notifier
  └─ Real-time — PG LISTEN/NOTIFY → NotificationService → SSE /api/notifications/stream (+ Discord webhooks)
```

Externals: PostgreSQL (raw `pg`), Linode API (VPS + App Platform + SSH bridge), App Platform agent (outbound WSS), Enhance API, PayRam (self-hosted payment processor), Resend/SMTP, Redis (rate-limit backing store).

**Hotspot files** (touch with care — most behavior funnels through them): `api/app.ts` (middleware pipeline, route registration, error handling), `api/config/index.ts` (`config` Proxy reading `process.env` at access time), `src/App.tsx` (route guards), `vite.config.ts` (proxy + SSE special-case for `/notifications/stream`), `api/middleware/rateLimiting.ts` (`smartRateLimit`), `api/middleware/sseAuth.ts`, `api/lib/wsAuth.ts`.

**WebSocket bridges**: several `'upgrade'` listeners coexist on the HTTP server — SSH terminal (`api/services/sshBridge.ts` — the reference implementation), OpenClaw chat proxy, App Platform agent WSS (device-token auth), App Platform console. Convention for a new bridge: auth via `api/lib/wsAuth.ts` (HttpOnly cookie — never query-string tokens), register `init<Name>Bridge(server)` in `api/server.ts`, and on path mismatch return **without destroying the socket** so the next listener can claim it.

**Anti-abuse layers** (don't conflate): `fraudGate` (allowlist → trusted IP → blocked IP in `fraud_ip_decisions`) → FraudLabsPro (one register screen; one wallet-order-create screen; capture reuses the recorded check; trusted IPs skip the HTTP screen). Full design: `git-docs/SECURITY.md`.

## Key conventions

- **npm only** — `pnpm` is not used; it corrupts `node_modules`. Root installs with `npm install`.
- **ESM imports require `.js` extension** on all local backend imports, even when source is `.ts` (`from '../lib/database.js'`).
- **TypeScript is intentionally lenient** (`strict: false`, `no-explicit-any: off`) — don't tighten it. **ESLint is the linter** — don't switch to Biome or another.
- **Never read `process.env` directly in routes/services** — use the `config` proxy from `api/config/index.ts`.
- **Multi-tenancy**: every resource query MUST scope by `organization_id`. Never fetch by ID alone.
- **Wallet check-then-debit**: lock the wallet row with `SELECT … FOR UPDATE` in the same transaction (TOCTOU prevention).
- **Migrations are append-only**, zero-padded `NNN_*.sql` in `migrations/`. Never edit an applied migration (SHA256 checksums validated). Apply with `node scripts/run-migration.js`.
- **Activity logging**: use `logActivity()` from `api/services/activityLogger.ts` for significant mutations (`vps.created`, `billing.credited`, `support.ticket_created`, …).
- **Frontend path alias** `@/` → `./src/`; backend uses relative paths with `.js`.
- **Frontend API calls**: use `apiClient` from `@/lib/api` (cookies, CSRF, org header, 401 auto-logout) — never manual `Authorization` headers. **Toasts**: the facade in `@/lib/toast`, not raw `sonner`.
- **UI design system**: shadcn **radix-nova** + Tailwind v4 + **7ovr** blocks. Body font **Geist**; **Geist Mono** for code/SSH only. **Corner radius is zero app-wide** — `--radius` tokens are `0`; use `rounded-none` for new buttons/cards/inputs/dialogs; `rounded-full` only for intentional circles. Do not reintroduce cyber/terminal FX aesthetics or JetBrains Mono.
- **ReUI free registry (`@reui`) is sanctioned** — install free components/examples with `npx shadcn@latest add @reui/<name> --yes` (npm only). Premium blocks/Motion Icons are not licensed.
- **Safe local dev**: `STARTUP_SIDE_EFFECTS_ENABLED=false` disables billing cron, metrics, and notification listeners on boot.
- **Vitest**: tests under `tests/{unit,integration}/` (Node env). `tests/setup.ts` stubs env so nothing spins up crons/listeners — follow that pattern; mock DB/PayRam/FraudLabsPro per-test.
- **Public route registration order matters** — public routes must be registered before `/api/hosting` status + `/api/blog` to avoid global auth.
- **Contact fraud allowlist is GET-only**: `GET /api/contact/config` may be allowlisted; `POST /api/contact` must not.
- **App Platform agent unit is hardcoded `gvpscloud-agent`** — `APP_PLATFORM_TAG` tags Linodes/firewalls only; never interpolate it into `agent/stackscript.sh` or the bootstrap script.
- **Enhance app catalog is incomplete** — synthesize missing `WebsiteAppKind` entries and dedupe against installed apps (see `api/routes/hosting/apps.ts` pattern).

## Required reading before editing

| Area | File |
|---|---|
| API routes (`api/routes/**`) | `git-docs/BACKEND.md` |
| Frontend (`src/**`) | `git-docs/FRONTEND.md` (incl. "Portal list UI checklist") |
| Migrations (`migrations/**`) | `git-docs/DATABASE.md` |
| Architecture / schema / env | `git-docs/ARCHITECTURE.md`, `git-docs/DATABASE.md`, `repo-docs/ENVIRONMENT_VARIABLES.md` |
| Feature deep-dives (App Platform, volumes, rescue mode, sessions, fraud, egress) | `git-docs/features/*`, `git-docs/SECURITY.md`, `git-docs/EGRESS_BILLING.md` |
| Enhance integration | `repo-docs/enhance-integration.md`, `git-docs/features/enhance-hosting-coverage.md` |
| Linode provider | `api/services/providers/ARCHITECTURE.md` |
| Full map + index | `git-docs/PROJECT_STRUCTURE.md`, `git-docs/FEATURES.md`, `git-docs/README.md` |
