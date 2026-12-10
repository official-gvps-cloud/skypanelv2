import type { IncomingMessage } from 'http';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { query } from './database.js';
import { tokenBlacklistService } from '../services/tokenBlacklistService.js';
import { AUTH_COOKIE_NAME } from './authCookies.js';
import { isJwtIssuedBeforeRevocation } from '../services/userCredentialRevocation.js';
import { getSecurityParityWsDenial } from '../services/securityParityService.js';
import { getUpgradeClientIp } from './ipDetection.js';

export interface WsAuthUser {
  id: string;
  email: string;
  role: string;
  organizationId?: string;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

/**
 * Reads the HttpOnly `skypanel_auth_token` cookie from a WebSocket upgrade request.
 * Tokens are never accepted from the query string (would leak in proxy logs).
 */
export function getTokenFromWsRequest(req: IncomingMessage): string | null {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[AUTH_COOKIE_NAME] || null;
}

/**
 * Admin IP allowlist for WS upgrades (SSH, App Platform console, OpenClaw).
 * Uses the same trusted-proxy rules as HTTP `getClientIP` — untrusted peers
 * cannot pass by sending `X-Forwarded-For: <allowlisted-ip>`.
 */
export function getWsClientIp(req?: IncomingMessage): string | undefined {
  return getUpgradeClientIp(req);
}

/**
 * Verifies the JWT from the upgrade request and resolves the user + their
 * active organization. Returns null on any failure. Shared by the SSH bridge
 * and the OpenClaw chat bridge so auth stays consistent.
 *
 * Mirrors `authenticateToken` (HTTP middleware): revoked tokens are rejected
 * via the blacklist, and non-admin users whose status is not `active` are
 * rejected. Admins are always exempt from the status check.
 */
export async function authenticateWs(
  token: string | null,
  req?: IncomingMessage,
): Promise<WsAuthUser | null> {
  if (!token) return null;
  try {
    // Reject revoked tokens (logout / remote session revoke).
    const isRevoked = await tokenBlacklistService.isRevoked(token);
    if (isRevoked) return null;

    const decoded = jwt.verify(token, config.JWT_SECRET) as any;
    const userRes = await query(
      'SELECT id, email, role, active_organization_id, status, email_verified, tokens_revoked_before, two_factor_enabled AS "twoFactorEnabled" FROM users WHERE id = $1',
      [decoded.userId],
    );
    if (userRes.rows.length === 0) return null;
    const user = userRes.rows[0];

    // Reject JWTs issued before a credential invalidation event.
    if (isJwtIssuedBeforeRevocation(decoded.iat, user.tokens_revoked_before)) {
      return null;
    }

    // Reject suspended/inactive users (admins are always exempt).
    if (user.role !== 'admin' && user.status && user.status !== 'active') return null;

    // Reject unverified accounts (mirror authenticateToken).
    if (user.email_verified === false) return null;

    let organizationId: string | undefined = undefined;

    if (user.active_organization_id) {
      try {
        const activeRes = await query(
          'SELECT organization_id FROM organization_members WHERE user_id = $1 AND organization_id = $2',
          [user.id, user.active_organization_id],
        );
        if (activeRes.rows.length > 0) {
          organizationId = user.active_organization_id;
        }
      } catch { /* table may not exist during migration */ }
    }

    if (!organizationId) {
      try {
        const orgRes = await query(
          'SELECT organization_id FROM organization_members WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1',
          [user.id],
        );
        organizationId = orgRes.rows[0]?.organization_id;
      } catch { /* ignore */ }
    }

    if (!organizationId) {
      try {
        const ownerRes = await query(
          'SELECT id FROM organizations WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1',
          [user.id],
        );
        organizationId = ownerRes.rows[0]?.id;
      } catch { /* ignore */ }
    }

    const denied = await getSecurityParityWsDenial({
      role: user.role,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      isImpersonating: Boolean(decoded.isImpersonating),
      clientIp: getWsClientIp(req),
    });
    if (denied) return null;

    return { id: user.id, email: user.email, role: user.role, organizationId };
  } catch {
    return null;
  }
}
