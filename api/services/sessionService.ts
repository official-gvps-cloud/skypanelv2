/**
 * Session management service
 *
 * Tracks signed-in sessions (devices) per user so they can be listed and
 * remotely revoked from /settings → Security → Sessions. Each session row's
 * `id` is the JWT `jti`; revoking a session writes `blacklist:<jti>` via the
 * token blacklist, which the per-request auth middleware already enforces — so
 * a revoked session's live (post-/me-rotation) token dies on its next request.
 *
 * See migrations/088_create_user_sessions_table.sql and the jti threading in
 * api/services/authService.ts.
 */
import jwt from 'jsonwebtoken';
import { UAParser } from 'ua-parser-js';
import { query } from '../lib/database.js';
import { tokenBlacklistService } from './tokenBlacklistService.js';

export class SessionNotFoundError extends Error {
  constructor(message = 'Session not found') {
    super(message);
    this.name = 'SessionNotFoundError';
  }
}

export class CannotRevokeCurrentSessionError extends Error {
  constructor(message = 'Cannot revoke your current session from here') {
    super(message);
    this.name = 'CannotRevokeCurrentSessionError';
  }
}

export interface SessionInfo {
  id: string;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  lastActiveAt: string;
  createdAt: string;
}

export interface CreateSessionInput {
  jti: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  /** The just-issued JWT, decoded (without verification) for its `exp`. */
  token: string;
}

/** Parse a raw user-agent string into human-readable browser + OS labels. */
export function parseUserAgent(
  userAgent: string | null | undefined,
): { browser: string | null; os: string | null } {
  if (!userAgent) return { browser: null, os: null };
  try {
    const parser = new UAParser(userAgent);
    return {
      browser: parser.getBrowser().name || null,
      os: parser.getOS().name || null,
    };
  } catch {
    return { browser: null, os: null };
  }
}

/** Decode a token's `exp` claim (seconds) into a Date, without verifying it. */
function decodeExpiry(token: string): Date | null {
  try {
    const decoded = jwt.decode(token) as { exp?: number } | null;
    if (decoded?.exp && typeof decoded.exp === 'number') {
      return new Date(decoded.exp * 1000);
    }
  } catch {
    // ignore — expiry is informational only
  }
  return null;
}

/**
 * Persist a new session row. On INSERT failure the just-issued JWT `jti` is
 * blacklisted immediately so an orphan token cannot remain usable without a
 * revocable session row (M2). Callers should treat a thrown error as login
 * failure after the JWT was issued.
 */
export async function createSession(input: CreateSessionInput): Promise<void> {
  const { jti, userId, ipAddress, userAgent, token } = input;
  const { browser, os } = parseUserAgent(userAgent);
  const expiresAt = decodeExpiry(token);
  try {
    await query(
      `INSERT INTO user_sessions (id, user_id, ip_address, user_agent, browser, os, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [jti, userId, ipAddress ?? null, userAgent ?? null, browser, os, expiresAt],
    );
  } catch (error) {
    console.error('[sessionService] Failed to create session record:', error);
    try {
      await tokenBlacklistService.revokeByJti(jti, userId);
    } catch (blacklistError) {
      console.error(
        '[sessionService] Failed to blacklist orphan jti after createSession failure:',
        blacklistError,
      );
    }
    throw error;
  }
}

/** List a user's active (non-revoked) sessions, most-recently-active first. */
export async function listSessions(userId: string): Promise<SessionInfo[]> {
  const result = await query(
    `SELECT id, browser, os, ip_address, user_agent, last_active_at, created_at
     FROM user_sessions
     WHERE user_id = $1 AND revoked_at IS NULL
     ORDER BY last_active_at DESC`,
    [userId],
  );
  return result.rows.map((row: any) => ({
    id: row.id,
    browser: row.browser,
    os: row.os,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    lastActiveAt: row.last_active_at,
    createdAt: row.created_at,
  }));
}

/**
 * Bump a session's last-active timestamp. Throttled to once per ~5 minutes per
 * session so the frequent /me + /refresh calls don't write on every request.
 * No-op (and never throws) when the session has no jti (legacy/impersonation).
 */
export async function touchSession(jti: string | undefined): Promise<void> {
  if (!jti) return;
  try {
    await query(
      `UPDATE user_sessions
       SET last_active_at = NOW()
       WHERE id = $1 AND revoked_at IS NULL AND last_active_at < NOW() - INTERVAL '5 minutes'`,
      [jti],
    );
  } catch (error) {
    console.warn('[sessionService] touchSession failed:', error);
  }
}

/**
 * Revoke a single session: mark it revoked (ownership-scoped) and blacklist its
 * jti so the device's live token is rejected on its next request.
 *
 * @throws {CannotRevokeCurrentSessionError} if `sessionId` is the caller's own
 *   current session (the UI disallows revoking the current session).
 * @throws {SessionNotFoundError} if the session doesn't exist or isn't owned by
 *   this user (no row updated).
 */
export async function revokeSession(
  userId: string,
  sessionId: string,
  currentJti?: string,
): Promise<void> {
  if (currentJti && sessionId === currentJti) {
    throw new CannotRevokeCurrentSessionError();
  }

  const result = await query(
    `UPDATE user_sessions
     SET revoked_at = NOW()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING id`,
    [sessionId, userId],
  );

  if (result.rows.length === 0) {
    throw new SessionNotFoundError();
  }

  await tokenBlacklistService.revokeByJti(sessionId, userId);
}

/**
 * Revoke every active session except the caller's current one. Returns the
 * number of sessions revoked. If `currentJti` is undefined (legacy token with
 * no tracked session), all of the user's tracked sessions are revoked.
 */
export async function revokeAllOtherSessions(
  userId: string,
  currentJti?: string,
): Promise<number> {
  const params: string[] = [userId];
  let currentExclusion = '';
  if (currentJti) {
    params.push(currentJti);
    currentExclusion = ` AND id <> $${params.length}`;
  }

  const result = await query(
    `UPDATE user_sessions
     SET revoked_at = NOW()
     WHERE user_id = $1 AND revoked_at IS NULL${currentExclusion}
     RETURNING id`,
    params,
  );

  await Promise.all(
    result.rows.map((row: any) => tokenBlacklistService.revokeByJti(row.id, userId)),
  );

  return result.rows.length;
}
