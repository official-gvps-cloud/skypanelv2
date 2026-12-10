# Session Management — View & Revoke Signed-In Sessions

Users can see every device currently signed into their account and remotely log
out any session **except their current one**, from **Settings → Security →
Sessions**. This closes a gap in the otherwise-stateless JWT auth model: without
it, the only way to invalidate a login on a lost/shared/stolen device was to
change the account password.

> **Back to**: [README](../../README.md) · [Features](../../git-docs/FEATURES.md) · [Security](../../git-docs/SECURITY.md)

---

## Why a stable `jti` (the core design)

Auth is **stateless JWT** — the token string rotates constantly. `/api/auth/me`
re-signs a fresh token on every cold page-load, and so does `/api/refresh`, so
storing a raw token to revoke later would go stale within one page load.

The fix reuses the existing enforcement machinery with **zero enforcement-layer
changes**:

- The blacklist's `extractJti` already prefers `payload.jti` over a hash.
- `authenticateToken` / `optionalAuth` already call `isRevoked()` on **every**
  request and reject blacklisted tokens with `401 TOKEN_REVOKED`.

So each login is given a **stable `jti` claim** (equal to the session row's
UUID), and that **same `jti` is preserved across every `/me` + `/refresh` token
rotation**. Revoking a session then reduces to "write `blacklist:<jti>`" — which
immediately kills the user's current (rotated) token on their next request. No
per-request DB lookup is added, and no new enforcement path is introduced.

```text
SESSION REVOCATION FLOW
-----------------------------------------------------------------------------
1. Login: authService.login() mints jti = uuidv4(); jwt payload carries it.
2. Route: createSession({ jti, userId, ip, userAgent, token })  → user_sessions row.
3. /me + /refresh: refreshToken preserves the SAME jti across re-signs;
                   touchSession(jti) bumps last_active_at (throttled to /5 min).
4. User revokes another session from /settings:
     revokeSession() → UPDATE user_sessions SET revoked_at = NOW()
                     → tokenBlacklistService.revokeByJti(jti)
5. That device's next request: authenticateToken → isRevoked(token) → 401
   TOKEN_REVOKED → frontend logs the device out.
```

### Critical TTL detail

Because `/me` re-signs with the full `expiresIn: JWT_EXPIRES_IN` on every cold
load (**sliding expiry**), the row's stored `expires_at` drifts into the past
while the rotated token is still live. The blacklist TTL is therefore computed
as `Date.now() + parseDuration(JWT_EXPIRES_IN) + 1h buffer` — **not** from
`expires_at`. Sizing it from `expires_at` would let the `blacklist:<jti>` key
expire before the rotated token does, and revocation would silently fail.

---

## Database

`user_sessions` table (migration `088_create_user_sessions_table.sql`):

| Column | Notes |
| --- | --- |
| `id` UUID PK | **Mirrors the JWT `jti`** — inserted explicitly on login |
| `user_id` UUID | FK → `users(id)` `ON DELETE CASCADE` |
| `ip_address`, `user_agent` | Raw values captured at login |
| `browser`, `os` | Parsed from `user_agent` via `ua-parser-js` (backend-only) |
| `last_active_at` | Bumped by `touchSession()` (throttled, no-op on legacy tokens) |
| `expires_at` | Informational only — decoded from the issuing token's `exp` |
| `revoked_at` | Set on revoke; active sessions are `revoked_at IS NULL` |
| `created_at` | Sign-in time shown in the UI |

Partial index `idx_user_sessions_user_active ON user_sessions(user_id) WHERE
revoked_at IS NULL` keeps the "list my active sessions" query fast.

---

## API

All routes are under `/api/auth` and require `authenticateToken` (scoped to
`req.user.id`):

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/auth/sessions` | List the caller's active sessions; each row tagged `isCurrent` when its `id` matches the request's `jti` |
| `DELETE` | `/api/auth/sessions/:id` | Revoke one session. **400** if `:id` is the caller's current session; **404** if not owned by the caller. Logs `auth.session_revoked` |
| `DELETE` | `/api/auth/sessions` | Revoke every active session except the current one; returns `{ revokedCount }` |

Backend files: `api/services/sessionService.ts` (core), `api/services/authService.ts`
(jti minting + preservation), `api/middleware/auth.ts` (`req.auth.jti`),
`api/routes/auth.ts` (routes + `createSession`/`touchSession` calls),
`api/services/tokenBlacklistService.ts` (`revokeByJti`).

---

## UI

A **SESSIONS** `<TerminalPanel>` inside the **Security tab** of `/settings`:

- Each row shows a device icon (laptop/phone/monitor, chosen from the parsed OS),
  `browser · OS`, the IP, **last-active** + **sign-in** times, and a **"Current"**
  badge on the active session.
- Per-row **Revoke** button (destructive, **disabled** for the current session),
  behind a confirmation dialog.
- **"Log out all others"** button at the top — disabled when there are no other
  sessions. `sonner` toasts report success/error.

Frontend files: `src/contexts/AuthContext.tsx` (`getSessions`,
`revokeSession`, `revokeAllOtherSessions`), `src/pages/Settings.tsx` (panel).

---

## Edge cases & safety

- **Impersonation uses a stable `jti`.** Impersonation tokens are signed in
  `api/routes/admin/users.ts` with a random `jti` and a fixed 1h expiry. `/me`
  and `/refresh` preserve that `jti` so force-end blacklisting keeps working
  after rotation. Exit blacklists the impersonation `jti` and restores the
  admin with a normal session row (`createSession`). Impersonation sessions
  are listed/force-ended from admin session APIs, not the user Settings UI.
  Admin APIs are blocked server-side while `isImpersonating` (except exit).
- **2FA two-step login is naturally safe.** `login` returns
  `{ require2fa: true }` before any `jwt.sign`, and the route calls
  `createSession` only on the step that actually issues a token.
- **Backward compatible.** Legacy `jti`-less tokens have `decoded.jti ===
  undefined` → never appear in `user_sessions`, can't be touched/revoked, and
  expire naturally in ≤ JWT_EXPIRES_IN (default 24h). Users get a session row
  on their next real login. No data migration of existing tokens.
- **Session creation is non-fatal.** If the `user_sessions` table is missing or
  the INSERT fails, `createSession` logs and continues — login is never blocked.
- **Redis down.** Same pre-existing limitation as logout today: the in-memory
  blacklist fallback is per-process, so in a multi-instance deploy without Redis
  a revoke on instance A isn't seen by instance B. This change makes that no
  worse; `isRevoked` still fails closed on decode errors.
