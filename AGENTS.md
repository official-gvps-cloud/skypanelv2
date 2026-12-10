# AGENTS.md

This file is the canonical coding-convention reference for AI coding agents working in this repository. Read it first.

> **Source of truth**: This file holds the canonical coding conventions, command reference, and repo quirks. Area authoring conventions live in [`git-docs/BACKEND.md`](./git-docs/BACKEND.md) (Route Authoring), [`git-docs/FRONTEND.md`](./git-docs/FRONTEND.md) (Frontend Authoring), and [`git-docs/DATABASE.md`](./git-docs/DATABASE.md) (Migration Authoring). Detailed prose lives in [`git-docs/`](./git-docs/) (architecture, features, deployment) and [`repo-docs/`](./repo-docs/) (environment variables, admin components, Enhance integration). [`CLAUDE.md`](./CLAUDE.md) mirrors this file; if the two ever drift, this file wins. Product/workplace shorthand lives in [`MEMORY.md`](./MEMORY.md) (hot cache) and [`memory/`](./memory/) (glossary, people, projects, context) — both gitignored local agent cache.

## What this is

SkyPanelV2 — proprietary full-stack VPS hosting reseller platform owned by Storm Moran / GVPS Cloud. Three product surfaces in one app:

- **Public Marketing** — `/`, `/pricing`, `/blog`, etc. (anonymous)
- **Customer Portal** — `/dashboard`, `/vps/*`, `/volumes` (block storage), `/app-platform` (App Platform), `/billing`, `/tickets`, `/ssh`, `/hosting/*`, `/blocked` (fraud gate) (authenticated)
- **Admin Dashboard** — `/admin/*` (admin role)

Stack: React 18 + Vite 6 + TypeScript frontend (`src/`), Express 4 + TypeScript ESM backend (`api/`), PostgreSQL 12+ (`migrations/`), PayRam self-hosted crypto processor for payments (BTC/ETH/USDC/USDT via hosted checkout + signed webhook; vendor API docs in `repo-docs/payram/`), Linode as the default VPS provider, Enhance API for shared hosting (incl. OpenClaw apps), hybrid anti-abuse (**FraudLabsPro** at register/payment + IP decisions in `fraudGate`), PG `LISTEN/NOTIFY` + SSE for real-time events + admin Discord webhooks, WebSocket SSH bridge via `xterm.js`/`ssh2`, OpenClaw chat WS proxy.

Revenue model: hourly billing from prepaid org wallets; `Linode base cost + admin markup = customer hourly rate`. VPS block storage volumes and egress transfer are billed hourly on the same wallet. **App Platform** is a third product: a dedicated Linode sold monthly-prepaid (cancel-at-period-end, no proration) — as of migration 166 it debits the same shared main wallet (`platform_wallets` is zeroed and kept for audit only). **Enhance hosting** subscriptions are monthly-prepaid and also debit the shared main wallet — migration 178 merged `hosting_wallets` (zeroed, kept for audit only) — except the first trial per plan per org, which starts free on a $0 wallet (no debit until conversion); wallet gating applies only after that eligibility is used, with the store redirecting to `/billing` (`409 code:"insufficient_balance"` for paid orders). Full design: [`git-docs/features/app-platform.md`](./git-docs/features/app-platform.md).

### FraudLabsPro + fraudGate (do not conflate)

| Layer | When | Notes | Code / where |
|-------|------|-------|--------------|
| **fraudGate** | Every request (browse, login, API) | Allowlist → trusted IP → blocked IP (`fraud_ip_decisions`) | `api/middleware/fraudGate.ts` |
| **FraudLabsPro** | Register + wallet order create (capture reuses the recorded check) | Trusted IPs skip the HTTP screen | `fraudLabsProService.ts` |

`fraudGate` order: allowlist (health, `/blocked`, assets — **not** login) → trusted IP pass → blocked IP → next. Reject shape: `403 code:fraud_blocked` or `302 /blocked?reason=`.

Full design: `git-docs/SECURITY.md`.

## Essential commands

```bash
npm run dev           # Vite (:5173) + Express (:3001) concurrently; auto-runs docs:api:sync
npm run dev-up        # Kills 3001/5173/8000 first, then dev
npm run client:dev    # Vite only
npm run server:dev    # nodemon -> tsx api/server.ts only
npm run start:dev      # Preview a production build locally (tsx api/server.ts + vite preview :5173)

npm run check         # tsc --noEmit (type check, no emit)
npm run lint          # ESLint (warnings OK, errors must be fixed)
npm run build         # tsc -b && vite build (production; prebuild gen:openapi + syncs API docs)
npm run linode:types:sync  # Regenerate api/types/linode-openapi.ts from repo-docs/linode-openapi.json
npm run agent:build            # Bundle agent/ → agent/dist/agent.mjs (required for App Platform enroll)

npm test                                  # vitest run (all tests under tests/)
npm run test:watch                        # vitest in watch mode
npm run test:coverage                     # vitest run --coverage (fraud modules)
npx vitest run tests/unit/fraudGate.test.ts   # run a single test file

npm run gen:openapi           # Regenerate OpenAPI spec from routes (auto-runs pre dev/build)
npm run gen:openapi:check     # Verify the committed OpenAPI spec is in sync

node scripts/run-migration.js   # Apply pending migrations only — SAFE
npm run seed:admin              # Create the default admin user — SAFE
node scripts/seed-branding.js   # Apply .env branding to DB content — SAFE

# ⛔ NEVER run any of the following — they DESTROY data:
#    npm run db:fresh
#    npm run db:reset
#    npm run db:reset:confirm
#    node scripts/reset-database.js   (with or without --confirm)
#    Any DROP DATABASE / DROP TABLE / TRUNCATE statement on a real environment.
# See "Database safety" in Critical conventions below.

npm run docs:api:audit        # Audit API doc coverage vs routes
npm run verify:prod           # check + lint + docs:api:audit + audit:security + verify:env
npm run kill-ports            # Free 3001, 5173, 8000

# Production
npm run pm2:start             # Build + start via PM2 (ecosystem.config.cjs)
npm run pm2:reload            # Graceful reload

# CLI TUI (admin console — separate Bun package)
npm run skypanel              # Requires Bun + SKYPANEL_API_TOKEN
```

> **Vitest** (`vitest.config.ts`) runs backend/service tests under `tests/` (Node env, not jsdom). Coverage currently targets the fraud modules (`api/services/fraudLabsProService.ts`, `api/services/fraudIpDecisionService.ts`, `api/middleware/fraudGate.ts`, `api/lib/contentType.ts`); `tests/setup.ts` forces `STARTUP_SIDE_EFFECTS_ENABLED=false` and stubs the env vars `api/app.ts` reads at import time, so tests never spin up the billing cron, PG `LISTEN/NOTIFY`, or ticket notifier. When adding tests: mock DB / PayRam / FraudLabsPro per-test, follow the existing `tests/setup.ts` pattern (don't introduce a real `.env` dependency), and add the new file under `tests/{unit,integration}/` per its scope. `verify:prod` does **not** run tests — it is `check + lint + docs:api:audit + audit:security + verify:env`. Security scanning via `npm run audit:security` (npm audit, high+) for dependency CVEs; deep code-level security review is done with on-demand Mimosa scans.

## High-level architecture

```
Browser (React 18 SPA)
  └─ Vite dev (:5173, proxies /api + SSE /notifications/stream)
       └─ TanStack Query + react-router-dom v7
            └─ src/lib/api (apiClient: HttpOnly cookie auth, CSRF, X-Organization-ID)

Express API (:3001) — api/app.ts is the central bottleneck
  ├─ Middleware (in order): fraudGate (trusted/blocked IP decisions) → smartRateLimit → authenticateApiKey → CSRF → routes
  │     api/middleware/{fraudGate,auth,rateLimiting,csrf,...}.ts
  ├─ Routes — api/routes/** (public before /api/hosting status + /api/blog to avoid global auth)
  ├─ Services — api/services/** (business logic; provider adapters under api/services/providers/)
  ├─ Crons — hourly billing, egress enforcement, ticket notifier, etc.
  └─ Real-time — PG LISTEN/NOTIFY → NotificationService → SSE /api/notifications/stream (+ Discord webhook dispatcher)

Data + externals
  ├─ PostgreSQL (raw `pg` via api/lib/database.ts)
  ├─ Linode API (VPS + App Platform provisioning, SSH bridge over WebSocket)
  ├─ App Platform agent (outbound WSS `/api/platform/agent`; Caddy + Docker on the Linode)
  ├─ Enhance API (shared hosting — see repo-docs/enhance-integration.md)
  ├─ PayRam self-hosted crypto processor (wallet funding — hosted checkout + signed webhook)
  ├─ Resend / SMTP (email)
  ├─ Redis (rate-limit backing store, sessionish state)
```

**Key hotspot files** (touch with care — most behavior funnels through them):

- `api/app.ts` — middleware pipeline, route registration, global error handling, serves `dist/` if present.
- `api/config/index.ts` — exports `config` as a `Proxy` reading `process.env` at access time. **Never read `process.env` directly in routes/services.**
- `src/App.tsx` — route guards (`<PublicRoute>`, `<ProtectedRoute>`, `<AdminRoute>`, `<VpsEnabledRoute>`, `<HostingEnabledRoute>`, `<MaintenanceGuard>`, etc.).
- `vite.config.ts` — proxy + SSE special-case for `/notifications/stream` (preserve this when changing proxy).
- `api/middleware/rateLimiting.ts` — `smartRateLimit` classifies users (cookie/Bearer/api-key), applies per-user/org/API-key overrides, separate dashboard vs API buckets. Named limiters include `contactFormRateLimiter` (`RATE_LIMIT_CONTACT_FORM_*`) and `registerRateLimiter` (`RATE_LIMIT_REGISTER_*`).
- `api/middleware/sseAuth.ts` — shared SSE cookie auth (`authenticateSSE`) for EventSource streams that cannot send custom Authorization headers.
- `api/lib/wsAuth.ts` — shared WebSocket auth helper (`getTokenFromWsRequest`, `authenticateWs`). All new WS bridges auth through this; do not read the auth cookie inline.

### WebSocket bridges

Several `'upgrade'` listeners coexist on the HTTP server — the SSH terminal bridge (`api/services/sshBridge.ts`, `xterm.js`/`ssh2`), the OpenClaw chat proxy (`api/services/openclawChatBridge.ts`; the OpenClaw Gateway protocol v4 client — Ed25519 device identity, challenge-nonce signing, and auto-approval of the bridge device via the Enhance devices API — lives in `api/services/openclawGateway.ts`; Enhance 12.25.8+ always requires pairing — there is no token-only / `device_auth_enabled=false` bypass), the App Platform agent WSS (`api/services/platformAgentBridge.ts`, device-token auth — not the browser cookie), and the App Platform console (`api/services/platformExecBridge.ts`, cookie `wsAuth` + password re-confirm). Convention for a new bridge:
- Auth via `api/lib/wsAuth.ts` — `getTokenFromWsRequest(req)` reads the HttpOnly `skypanel_auth_token` cookie; `authenticateWs(token)` verifies it. **Never accept WS auth tokens from the query string** (they'd leak in proxy logs). The SSH bridge (`api/services/sshBridge.ts`) **is the reference implementation** — it already uses `wsAuth`; copy that pattern for any new bridge. Cookie names are project-prefixed (`api/lib/authCookies.ts`) so other local apps on `localhost:<port>` cannot overwrite the session (browsers ignore port for cookies).
- Register with `init<Name>Bridge(server)` called from `api/server.ts`, next to `initSSHBridge` / `initPlatformAgentBridge` / `initPlatformExecBridge` / `initOpenclawChatBridge`.
- On path mismatch, **return without destroying the socket** so the next `'upgrade'` listener can claim the path. Only the handler that calls `wss.handleUpgrade` completes the upgrade.

## Critical conventions (don't skip)

- **⛔ Never create a branch, open a PR, commit, or push without explicit user approval.** This is a trunk-based workflow — work happens on `main`, the user pushes to `main`, and there is no PR review pipeline. **Never** run `git checkout -b`, `git switch -c`, `gh pr create`, `git commit`, or `git push` unless the user has said to. When a task is finished, present the diff and **stop** — wait for the user's explicit "commit" / "push" / similar. Creating branches "by default" is wrong here, even though other repos may expect it. If you believe a branch is genuinely warranted (e.g. the user asked for an isolated experiment), **ask first** and respect the answer.
- **⛔ Database resets are FORBIDDEN — never run one, in any environment.** A reset destroys all production/staging/dev data permanently. The following are banned commands and must never be executed, suggested, or run as part of a script: `npm run db:fresh`, `npm run db:reset`, `npm run db:reset:confirm`, `node scripts/reset-database.js` (with or without `--confirm`), and any raw `DROP DATABASE`, `DROP TABLE`, or `TRUNCATE` statement against a real database. The only safe DB operations are: `node scripts/run-migration.js` (apply pending migrations), `npm run seed:admin` (create the default admin user), and `node scripts/seed-branding.js` (apply branding to content). Schema changes go through **new append-only migrations** in `migrations/`, never by editing or resetting existing ones. If a task seems to require a reset, **stop and ask the user** — do not proceed.
- **Use `npm install` at the root — `pnpm` is not used in this repo.** There is no `pnpm-workspace.yaml`; the package manager is pinned to npm via the `packageManager` field in `package.json`. Running `pnpm install` at the root (or letting a tool such as the shadcn CLI auto-detect pnpm and install with it) corrupts the npm-managed `node_modules`. Recovery: delete any `pnpm-lock.yaml` and `node_modules/.pnpm`, then re-run `npm install`. When running a CLI that may auto-detect the package manager, confirm it resolves to npm first.
- **ESM imports require `.js` extension** on all local backend imports, even when source is `.ts` (`from '../lib/database.js'`).
- **TypeScript is intentionally lenient** — `strict: false`, `noUnusedLocals: false`, `no-explicit-any: off`. Don't tighten the config.
- **ESLint is the active linter** (`npm run lint` → `eslint .`, config in `eslint.config.js`). Do not introduce Biome or switch linting away from ESLint.
- **UI design system:** shadcn **radix-nova** (Radix UI primitives) + Tailwind v4 + **7ovr** blocks (`@7ovr` registry in `components.json`). Body font is **Geist**; mono is **Geist Mono** for code/SSH only.
- **Soft geometry:** Corner radius is a global brand constant, not a per-preset choice. `--radius` is `0.5rem` in `src/index.css` `:root`; the `@theme` scale is `--radius-sm…4xl` = `0.375 / 0.5 / 0.625 / 0.75 / 1 / 1.5 / 2rem`. Every theme preset’s shared `radius` is `"0.5rem"` in `src/theme/presets.ts`. Shared chrome (`src/components/ui/*`, ReUI/shared frames) uses `rounded-md` for controls and `rounded-lg` for cards/dialogs/popovers. Color presets do **not** change radius. Prefer `rounded-md`/`rounded-lg` for new buttons/cards/inputs/dialogs; reserve `rounded-full` for intentional circles only (avatars, scrollbar thumbs). Keep `rounded-none` only where joining requires it (button-group seams, calendar range-middle, flush mobile sheets). Exception: the opt-in `uiStyle: neobrutalism` admin toggle (Admin → Theme → Interface Style, gated skin in `src/styles/neobrutalism.css`) intentionally zeroes radius and adds 2px hard borders/offset shadows while enabled — do not "fix" it back to soft geometry.
- **Light mode is tinted, not pure white:** light `--background` / `--sidebar-background` are `hsl(240 5% 97%)` with white `--card` / `--popover` for elevation, `--border` / `--input` at `hsl(240 6% 84%)`. The values live in both `src/index.css :root` and the mono preset light block in `src/theme/presets.ts` (all non-brand-kit presets inherit mono surfaces) — change them together. Do **not** regress to `0 0% 100%` backgrounds, ≥90%-lightness borders, or `--muted`-white decorative glows (light-mode marketing decorations use low `--primary` tints). Full rules: [`git-docs/FRONTEND.md`](./git-docs/FRONTEND.md) (“Light-mode surface tint”).
- **Do not reintroduce the cyber/terminal FX aesthetic (matrix/scanline/scramble canvas effects, `DataStreamCanvas`, terminal-cosplay chrome) or JetBrains Mono as the product body font.** ReUI's free registry (`@reui` in `components.json`) **is sanctioned** — install free components and free `c-*` examples with `npx shadcn@latest add @reui/<name> --yes` (npm only; never pnpm). Adapt by reuse; never restyle back into the old terminal look. Premium ReUI blocks/Motion Icons are not licensed. Portal list pages follow the VPS gold standard documented in [`git-docs/FRONTEND.md`](./git-docs/FRONTEND.md) (“Portal list UI checklist”).
- **Frontend path alias**: `@/` → `./src/`. Backend: relative paths with `.js`.
- **Frontend API calls**: use `apiClient` from `@/lib/api` — it handles cookies, CSRF, org header, 401 auto-logout. Don't add `Authorization` headers manually.
- **Toasts**: use the facade from `@/lib/toast` (not raw `sonner`) so accents stay on theme tokens.
- **⛔ No browser automation without explicit permission, every chat.** Never use any Cursor Browser tools (`browser_navigate`, `browser_tabs`, `browser_click`, `browser_cdp`, `browser_take_screenshot`, `browser_lock`, …) or open any URL/tab unless the user explicitly asks for browser verification in the current chat. Plan steps that say "live UI check" are not permission — skip them and say so; verify with unit tests, `npm run check`/`lint`, and `curl` instead. If a browser check seems needed, ask first and wait for a yes in that chat. See `.cursor/rules/no-browser-automation-without-permission.mdc`.
- **Wallet balance checks**: when checking then debiting a wallet (egress purchase, overage debit, VPS/volume create), lock the wallet row with `SELECT … FOR UPDATE` inside the same transaction to prevent TOCTOU races.
- **Contact fraud allowlist is GET-only**: `GET /api/contact/config` may be allowlisted for blocked IPs; `POST /api/contact` is **not**.
- **Multi-tenancy**: every resource query MUST scope by `organization_id`. Never fetch by ID alone.
- **Migrations are append-only**, zero-padded `NNN_*.sql` in `migrations/`. Never edit an applied migration. The runner validates SHA256 checksums. To apply a new migration, run `node scripts/run-migration.js` — never `db:fresh` / `db:reset` (see "Database resets are FORBIDDEN" above).
- **Activity logging** — use `logActivity()` from `api/services/activityLogger.ts` for significant mutations (action types: `vps.created`, `vps.power_on`, `ssh.session_started`, `billing.credited`, `support.ticket_created`, `auth.session_revoked`, `blog.post_*`, etc.).
- **Config is read at access time** via the `config` proxy; `validateConfig()` runs at import time of `api/app.ts` and `process.exit(1)` on missing critical vars in production.
- **App Platform agent unit is hardcoded `gvpscloud-agent`.** `APP_PLATFORM_TAG` tags new App Platform Linodes and firewalls only (same idea as `VPS_TAG`). Do **not** interpolate it into `agent/stackscript.sh` or `GET /agent/bootstrap.sh`. Host paths stay `/opt/skypanel-agent` and `/etc/skypanel-agent.env`.
- **Safe local dev**: set `STARTUP_SIDE_EFFECTS_ENABLED=false` to disable metrics persistence, billing cron, and notification listeners on boot.
- **Enhance app catalog is incomplete** — the subscription `installable-apps` endpoint omits valid `WebsiteAppKind` values (e.g. `openclaw` is a valid enum per `repo-docs/enhance-oas3-api.yaml` but isn't advertised). `api/routes/hosting/apps.ts` synthesizes missing entries and re-checks installed apps to avoid suggesting a duplicate install. OpenClaw synthesis and the installable list are also gated by the plan’s Enhance `Plan.allowedApps` (synced into `hosting_plans.features.allowedApps`; unset/null = all apps). When wiring a new Enhance app into the Apps tab, follow the same synthesize-then-dedupe pattern rather than relying on the catalog alone.

## Required reading before editing

| Area | File |
|---|---|
| API routes (`api/routes/**`) | `git-docs/BACKEND.md` — Route Authoring Conventions |
| Frontend (`src/**`) | `git-docs/FRONTEND.md` — Frontend Authoring Conventions |
| Migrations (`migrations/**`) | `git-docs/DATABASE.md` — Migration Authoring Conventions |
| System architecture | `git-docs/ARCHITECTURE.md` |
| Backend layout | `git-docs/BACKEND.md` |
| Frontend layout | `git-docs/FRONTEND.md` |
| Database schema | `git-docs/DATABASE.md` |
| Environment variables | `repo-docs/ENVIRONMENT_VARIABLES.md` |
| Enhance hosting integration | `repo-docs/enhance-integration.md` |
| Enhance API coverage (per hosting tab) | `git-docs/features/enhance-hosting-coverage.md` |
| App Platform (PaaS) | `git-docs/features/app-platform.md` |
| VPS Block Storage Volumes | `git-docs/features/volumes-user-flow.md` |
| VPS Rescue Mode | `git-docs/features/vps-rescue-mode.md` |
| Fraud / VPN-Proxy-Tor detection | `git-docs/SECURITY.md` ("Fraud Prevention") |
| Session management & remote revocation | `git-docs/features/session-management.md` |
| Operational docs index | `git-docs/README.md` |
| Linode provider | `api/services/providers/ARCHITECTURE.md` |
| TUI CLI | `git-docs/CLI.md`, `cli/skypanel.tsx` |
| Repo file-tree map | `git-docs/PROJECT_STRUCTURE.md` |
| Local dev setup & run | `git-docs/DEVELOPMENT.md` |
| Egress-transfer billing | `git-docs/EGRESS_BILLING.md` |
| Feature index | `git-docs/FEATURES.md` |
| Build & deploy (PM2, Vercel, env) | `git-docs/DEPLOYMENT.md` |
