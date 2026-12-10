# Admin Troubleshooting Guide

Operational troubleshooting for the admin surfaces of SkyPanelV2. This guide
reflects the **real** authentication model, scripts, and logging behavior of
the current codebase.

> **Database safety:** Never run `DROP DATABASE`, `DROP TABLE`, `TRUNCATE`, or
> bulk `DELETE`/`UPDATE` against a real (dev/staging/prod) database — they are
> forbidden in this project (see
> [`git-docs/DATABASE.md`](../git-docs/DATABASE.md#migration-authoring-conventions)).
> The only safe DB
> operations are `node scripts/run-migration.js` (apply pending migrations),
> `npm run seed:admin` (seed the default admin), and
> `node scripts/seed-branding.js`. The SQL in this guide is **read-only
> introspection only**.

## Table of Contents

- [Authentication & sessions](#authentication--sessions)
- [Real-time Events & WebSockets](#real-time-events--websockets)
- [Admin access](#admin-access)
- [Network security](#network-security)
- [FraudLabsPro & IP Source-Blocking](#fraudlabspro--ip-source-blocking)
- [Organization & member management](#organization--member-management)
- [Admin UI / data loading](#admin-ui--data-loading)
- [Database & connection pool](#database--connection-pool)
- [Logging](#logging)
- [Diagnostic scripts](#diagnostic-scripts)

## Authentication & sessions

### How auth actually works

SkyPanelV2 uses **HttpOnly cookie auth**, not bearer tokens in `localStorage`.
Do not look for a JWT in `localStorage` — there isn't one.

- The frontend `apiClient` ([`src/lib/api.ts`](../src/lib/api.ts)) sends every
  request with `credentials: "include"`, an `X-CSRF-Token` header, and an
  `X-Organization-ID` header. The session JWT travels in the **HttpOnly
  `skypanel_auth_token` cookie**.
- Server-side, `authenticateToken` ([`api/middleware/auth.ts`](../api/middleware/auth.ts))
  reads the `Authorization: Bearer` header **first, then falls back to the
  `skypanel_auth_token` cookie**. The cookie path is the intended browser path; the
  Bearer path exists for API clients/scripts.
- Tokens can be **remotely revoked** (denylist) — see
  [Session management](../git-docs/features/session-management.md). Revoking a
  session invalidates the JWT even before `JWT_EXPIRES_IN`.

### Issue: 401 "Access token required" / unexpected logouts

**Likely causes:** cookie not sent (`credentials: "include"` missing or blocked),
CSRF token missing/stale, session revoked, or token past `JWT_EXPIRES_IN`.

**Diagnose:**
1. In the browser, check the request in DevTools → Network: is the
   `skypanel_auth_token` cookie present on the request? Is `X-CSRF-Token` set?
2. Confirm the `skypanel_csrf_token` cookie exists (it's paired with the header
   token). The CSRF token is read from that cookie and echoed in the header by
   `apiClient`.
3. A revoked token is logged server-side: `Authentication attempt with revoked
   token` (`api/middleware/auth.ts`). Check [PM2 logs](#logging).
4. The `apiClient` auto-logs-out on a 401 from a non-auth endpoint
   (`setupAutoLogout`); auth endpoints (`/auth/login`, `/auth/verify-email`,
   `/auth/reset-password`, …) are intentionally excluded so they don't loop.

**Fix:** have the user log in again (re-issues the cookie + CSRF token). If the
cookie isn't being set at all, check `CLIENT_URL`/`CORS_ORIGINS` and that the
frontend and API are on origins the cookie can flow between.

### Issue: CSRF validation failures

- Enforcement is on by default (`CSRF_ENFORCE=true`). **`CSRF_ENFORCE=false` is
  refused in production** — the app logs an error and exits at startup.
- Use `CSRF_SHADOW_MODE=true` to log failures without rejecting, useful for
  staged validation without breaking sessions.

## Real-time Events & WebSockets

### Issue: SSE or WebSocket bridge rejecting connections

Both Server-Sent Events (`/api/notifications/stream`) and WebSocket bridges (`/api/vps/:id/ssh`, `/api/hosting/:siteId/openclaw/chat`) bypass standard Express middleware because they use custom headers or `'upgrade'` events.

- **Auth Helper**: They **must** authenticate via the `skypanel_auth_token` cookie. Check `authenticateSSE` (for SSE) and `wsAuth.ts` (for WebSockets).
- **Vite Proxy**: Ensure `vite.config.ts` has the bypass logic for `/api/notifications/stream` so the proxy forwards it cleanly without buffering.
- **WebSocket Upgrade**: Ensure the `upgrade` event listeners in the bridge services (`api/services/sshBridge.ts`, `api/services/platformAgentBridge.ts`, `api/services/platformExecBridge.ts`, `api/services/openclawChatBridge.ts` — wired up by `api/server.ts`) don't eagerly destroy the socket if the URL path doesn't match—let other bridge handlers check the path first.

## Admin access

### Issue: "Admin access required" / 403 on `/api/admin/*`

Admin routes are gated by `requireAdmin = requireRole(['admin'])`
(`api/middleware/auth.ts`). A 403 means the authenticated user's `role` is not
`admin`.

**Diagnose (read-only):**
```sql
SELECT id, email, name, role, status FROM users WHERE email = 'someone@example.com';
```

**Promote to admin** — use the canonical admin-seed script with explicit
`DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASSWORD` values:
```bash
DEFAULT_ADMIN_EMAIL=admin@yourdomain.com DEFAULT_ADMIN_PASSWORD='choose-a-strong-password' \
  npm run seed:admin
```

One-off promotion scripts also exist but are **narrow**:
- `scripts/promote-to-admin.js` — **hardcoded** to promote a single literal
  email (`john@example.com`); edit it before use, or prefer `ensure-admin-user.js`.
- `scripts/update-admin-password.js` — reset an admin password.

After promoting, the user must **log out and back in** so a fresh JWT carrying
the `admin` role is issued (the role is baked into the token at sign-in).

**Verify** the role took effect:
```bash
node scripts/verify-admin-status.js
node scripts/check-admin-users.js
```

> Note: `authenticateToken` also enforces that **non-admin** users have
> `status = 'active'`; suspended users are rejected even with a valid token.

## Network security

Site-wide layers: FraudLabsPro IP decisions (`fraud_ip_decisions`) via `fraudGate`.
Login is **not** exempt — add a trusted IP decision before blocking your own admin IP.

`fraudGate` order: allowlist → trusted IP → blocked IP.

Admin: Security Controls → FraudLabsPro → IP Decisions for trusted/blocked overrides.

### Admin IP Decisions list (paginated)

`GET /api/admin/fraud-checks/ip-decisions` is server-side paginated (not fetch-all):

| Query | Default | Notes |
|-------|---------|--------|
| `limit` | `25` | Clamped 1–200 |
| `offset` | `0` | Page offset |
| `q` | — | Optional IP substring search (`ILIKE`) |
| `decision` | — | Optional `blocked` or `trusted` |
| `origin` | — | Optional `manual` or `fraudlabspro` |

Response includes `decisions`, `pagination: { total, limit, offset }` (filtered total),
and `summary: { total, blocked, trusted }` — **summary is always global**
(unfiltered) so hero counts stay correct while the table is filtered/paged.

Delete a decision: `DELETE /api/admin/fraud-checks/ip-decisions/:id` (see
`api/routes/admin/fraud.ts`).

## FraudLabsPro & IP Source-Blocking

### Issue: Legitimate user rejected with `code: fraud_blocked`

FraudLabsPro scores registrations and wallet top-ups. A high score (or VPN/Tor/disposable email detection) will block the action and may write a blocked row to `fraud_ip_decisions`.
1. Check **Security Controls → FraudLabsPro** for the check (IP / email).
2. If it's a false positive, use **Allow** (`POST /api/admin/fraud-checks/:id/review` with `action: "allow"`). That removes only the linked FLP block.
3. To permanently exempt the IP, use **Trust IP** on the check or add a trusted decision under IP Decisions. FLP automation cannot overwrite trust.

## Organization & member management

All org/member create/edit/delete flows live **inline** in
[`src/components/admin/OrganizationManagement.tsx`](../src/components/admin/OrganizationManagement.tsx)
(see [`ADMIN_COMPONENTS.md`](./ADMIN_COMPONENTS.md)). There are no separate
modal child files.

### Issue: "Organization name already exists"

Name/slug uniqueness is enforced; deleted orgs may still reserve the slug.

**Diagnose (read-only):**
```sql
SELECT id, name, slug, deleted_at FROM organizations WHERE LOWER(name) = LOWER('Your Org Name');
```

If a soft-deleted org is holding the slug, prefer renaming/deleting via the
admin UI. **Do not** run `DELETE FROM organizations …` against a real database.

### Issue: Cannot remove an organization owner

By design — ownership must be transferred first. In `OrganizationManagement`,
change the member's role to `owner` (inline per-row `<Select>`), which transfers
ownership, then remove the former owner.

### Issue: Role change not reflected in the UI

Invalidate the relevant TanStack Query cache after a mutation:
```ts
queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] });
queryClient.invalidateQueries({ queryKey: ['admin', 'organizations', orgId] });
```
`OrganizationManagement` refetches on success; if you've added a custom
mutation, ensure it invalidates the same keys.

## Admin UI / data loading

### Issue: Admin page shows "User not found" or loads partially

- Validate the user id is a UUID; `AdminUserDetail` fetches
  `/api/admin/users/:id/detail` which returns profile + VPS + hosting + billing
  + activity in one call.
- A 404 short-circuits the retry logic. Confirm the user exists (read-only):
  ```sql
  SELECT id, email, role FROM users WHERE id = 'uuid-here';
  ```
- Partial data (missing VPS/billing) usually means an upstream provider call
  failed; check [PM2 logs](#logging) for the specific provider error.

### Issue: Slow admin list loading

Lists use TanStack Query with server-side filtering. If a list is slow, check
the underlying query is scoped by `organization_id` (multi-tenancy rule) and
that DB indexes are present. Avoid fetching unscoped "all orgs" data from the
client.

## Database & connection pool

### Issue: "too many connections" / connection timeouts

The app uses a `pg` `Pool` ([`api/lib/database.ts`](../api/lib/database.ts)).
Symptoms: `too many connections`, slow queries, connection timeouts.

- Confirm the Postgres `max_connections` can accommodate the pool size ×
  process count (PM2 runs multiple instances in production).
- Long-lived LISTEN/NOTIFY clients (SSE, notifications) hold connections —
  set `STARTUP_SIDE_EFFECTS_ENABLED=false` for validation-only boots to avoid
  starting them.
- Inspect constraints **read-only** (do not alter schemas manually; use
  append-only migrations):
  ```sql
  SELECT table_name, column_name, constraint_name
  FROM information_schema.key_column_usage
  WHERE table_schema = 'public' AND table_name = 'organizations';
  ```

### Issue: Foreign-key violations on delete

Deletions are cascaded by the application/migrations, not by ad-hoc SQL. If a
delete fails with an FK violation, the row has dependent records that the
service layer is responsible for cleaning up. **Do not** drop constraints or
run cascading `DELETE`s against a real database — report it as a bug and fix
the service-layer cleanup instead.

## Logging

The application logs to **stdout/stderr only** via `console.*` — there is **no
`logs/app.log` file** and no file-logging transport (no winston/DailyRotateFile).

- **Development:** logs appear in the terminal running `npm run dev` (Express
  output from the `server:dev` pane).
- **Production (PM2):** use `pm2 logs skypanelv2-api` (or
  `npm run pm2:reload`'s process). PM2 captures stdout/stderr to its default
  log locations.
- Sensitive values (provider tokens, PayRam payloads, recipient emails) are
  **redacted** before logging (security hardening, commit `c91fd81`).

## Diagnostic scripts

All scripts below exist in [`scripts/`](../scripts/). Run from the repo root.

| Command | Purpose |
|---|---|
| `npm run seed:admin` | Seed/ensure the default admin (`ensure-admin-user.js`). |
| `node scripts/check-admin-users.js` | List admin users. |
| `node scripts/verify-admin-status.js` | Verify an admin's status/role. |
| `node scripts/update-admin-password.js` | Reset an admin password. |
| `node scripts/check-platform-settings.js` | Inspect platform settings. |
| `node scripts/check-migration.js` | Show migration status. |
| `node scripts/run-migration.js` | Apply pending migrations (safe). |
| `node scripts/seed-branding.js` | Apply `.env` branding to DB content (safe). |
| `node scripts/verify-env.js` (`npm run verify:env`) | Validate required env vars. |

> **Do not** run `node scripts/test-connection.js`, `node scripts/test-smtp.js`,
> `npm run db:fresh`, `npm run db:reset`, or `node scripts/reset-database.js` —
> the first two don't exist in this repo, and the rest **destroy data** and are
> forbidden (see the banner at the top).

### Gathering info for a bug report

When reporting an issue, include:
1. Browser DevTools → Network: the failing request/response (status, body,
   request headers minus cookies).
2. Browser DevTools → Console errors.
3. The relevant `pm2 logs` (or dev-server) excerpt — sanitize secrets first.
4. Exact steps to reproduce and expected vs. actual behavior.
