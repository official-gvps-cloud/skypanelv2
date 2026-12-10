/**
 * Shared SSE cookie-based authentication middleware.
 *
 * EventSource cannot send custom `Authorization` headers, so SSE endpoints
 * authenticate via the HttpOnly `skypanel_auth_token` cookie (the browser
 * auto-attaches it for same-origin requests). We intentionally do NOT
 * accept a `?token=` query string — that would leak the credential into
 * proxy/CDN access logs.
 *
 * The original implementation lived inline in `api/routes/notifications.ts`;
 * the same auth shape is now used by admin + support ticket stream routes,
 * so it is hoisted here and re-exported for both.
 */
import { Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config/index.js";
import { query } from "../lib/database.js";
import { tokenBlacklistService } from "../services/tokenBlacklistService.js";
import { AUTH_COOKIE_NAME } from "../lib/authCookies.js";
import { isJwtIssuedBeforeRevocation } from "../services/userCredentialRevocation.js";
import {
  AuthenticatedRequest,
  resolveOrganizationIdForUser,
} from "./auth.js";

export const authenticateSSE = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;

    if (!token) {
      res.status(401).json({ error: "Access token required" });
      return;
    }

    // Reject tokens revoked via logout, password reset, or admin revocation.
    const isRevoked = await tokenBlacklistService.isRevoked(token);
    if (isRevoked) {
      res.status(401).json({
        error: "Token has been revoked",
        code: "TOKEN_REVOKED",
      });
      return;
    }

    let decoded: { userId: string; iat?: number };
    try {
      decoded = jwt.verify(token, config.JWT_SECRET) as {
        userId: string;
        iat?: number;
      };
    } catch {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    const userResult = await query(
      "SELECT id, email, role, active_organization_id, status, email_verified, tokens_revoked_before, two_factor_enabled AS \"twoFactorEnabled\" FROM users WHERE id = $1",
      [decoded.userId],
    );

    if (userResult.rows.length === 0) {
      res.status(401).json({ error: "Invalid token" });
      return;
    }

    const user = userResult.rows[0];

    // Reject JWTs issued before a credential invalidation event.
    if (isJwtIssuedBeforeRevocation(decoded.iat, user.tokens_revoked_before)) {
      res.status(401).json({
        error: "Token has been revoked",
        code: "TOKEN_REVOKED",
      });
      return;
    }

    // Mirror authenticateToken: reject suspended/inactive non-admins.
    if (user.role !== "admin" && user.status && user.status !== "active") {
      res.status(403).json({
        error: "Account is suspended",
        code: "ACCOUNT_SUSPENDED",
      });
      return;
    }

    // Mirror authenticateToken: never accept JWTs for unverified accounts.
    if (user.email_verified === false) {
      res.status(403).json({
        error: "Email not verified",
        code: "email_not_verified",
        email: user.email,
      });
      return;
    }

    // EventSource cannot set X-Organization-ID; honor active_organization_id
    // then first membership / owned org via the shared resolver.
    const organizationId = await resolveOrganizationIdForUser({
      userId: user.id,
      email: user.email,
      role: user.role,
      activeOrganizationId: user.active_organization_id,
      headerOrgId: undefined,
    });

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      organizationId,
      twoFactorEnabled: user.twoFactorEnabled,
    };
    req.auth = {
      token,
      iat: decoded.iat,
      isImpersonating: false,
    };

    const { enforceSecurityParity } = await import("./securityParity.js");
    const blocked = await enforceSecurityParity(req, res);
    if (blocked) return;

    next();
  } catch (error) {
    console.error("SSE authentication error:", error);
    res.status(401).json({ error: "Invalid token" });
  }
};
