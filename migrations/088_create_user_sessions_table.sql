-- Migration 088: User sessions (device/session tracking + remote revocation)
--
-- Tracks each signed-in session so users can see where they are logged in
-- (/settings → Security → Sessions) and remotely revoke other sessions.
--
-- Each login creates a row here and the row's `id` is embedded in the issued
-- JWT as the `jti` claim (see api/services/authService.ts). Because the token
-- blacklist (api/services/tokenBlacklistService.ts) keys revoked tokens by
-- their `jti`, revoking a session is simply: write blacklist:<jti>. The
-- stable jti survives /me + /refresh token rotations, so a revoke immediately
-- invalidates the live (rotated) token on the device's next request.
--
-- `browser`/`os` are parsed from the raw `user_agent` at creation time
-- (ua-parser-js); `user_agent` is retained verbatim for debugging.
--
-- Append-only.

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  -- mirrors the JWT jti; always inserted explicitly
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address VARCHAR(64),
  user_agent TEXT,
  browser VARCHAR(100),
  os VARCHAR(100),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The sessions list only ever queries a user's non-revoked rows; the partial
-- index keeps that hot path small and index-only.
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
  ON user_sessions (user_id)
  WHERE revoked_at IS NULL;

COMMENT ON TABLE user_sessions IS
  'Signed-in sessions per user. id mirrors the JWT jti claim so a session can be revoked via the token blacklist (blacklist:<jti>).';
