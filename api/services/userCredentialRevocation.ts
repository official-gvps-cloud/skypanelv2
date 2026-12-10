/**
 * Shared credential revocation helpers (M1 / M3).
 *
 * Used when an account is suspended/inactivated, or when a password is
 * reset/changed: revoke live sessions, deactivate API keys, and optionally
 * stamp `tokens_revoked_before` so JWTs issued before that moment die even
 * if they never had a `user_sessions` row.
 */
import { query } from '../lib/database.js';
import { revokeAllOtherSessions } from './sessionService.js';

/**
 * Deactivate every active API key for a user. Returns the number deactivated.
 */
export async function deactivateUserApiKeys(userId: string): Promise<number> {
  const result = await query(
    `UPDATE user_api_keys
     SET active = false, updated_at = NOW()
     WHERE user_id = $1 AND active = true
     RETURNING id`,
    [userId],
  );
  return result.rows.length;
}

/**
 * Stamp `users.tokens_revoked_before = NOW()` so JWTs with earlier `iat` fail
 * authenticateToken / authenticateSSE / authenticateWs checks.
 */
export async function stampTokensRevokedBefore(userId: string): Promise<void> {
  await query(
    `UPDATE users SET tokens_revoked_before = NOW(), updated_at = NOW() WHERE id = $1`,
    [userId],
  );
}

export interface RevokeUserCredentialsOptions {
  /** When set, this session jti is kept; omit to revoke every session. */
  keepJti?: string;
  /** Also set tokens_revoked_before = NOW() (password reset/change). */
  stampTokensRevokedBefore?: boolean;
}

export interface RevokeUserCredentialsResult {
  sessionsRevoked: number;
  apiKeysDeactivated: number;
}

/**
 * Revoke sessions + deactivate API keys (+ optional JWT cutoff stamp).
 */
export async function revokeUserCredentials(
  userId: string,
  options: RevokeUserCredentialsOptions = {},
): Promise<RevokeUserCredentialsResult> {
  const sessionsRevoked = await revokeAllOtherSessions(userId, options.keepJti);
  const apiKeysDeactivated = await deactivateUserApiKeys(userId);

  if (options.stampTokensRevokedBefore) {
    await stampTokensRevokedBefore(userId);
  }

  return { sessionsRevoked, apiKeysDeactivated };
}

/**
 * True when a JWT `iat` (seconds) is strictly before `tokens_revoked_before`.
 */
export function isJwtIssuedBeforeRevocation(
  iat: number | undefined,
  tokensRevokedBefore: Date | string | null | undefined,
): boolean {
  if (typeof iat !== 'number' || !tokensRevokedBefore) {
    return false;
  }
  const revokedAtMs = new Date(tokensRevokedBefore).getTime();
  if (Number.isNaN(revokedAtMs)) {
    return false;
  }
  return iat < Math.floor(revokedAtMs / 1000);
}
