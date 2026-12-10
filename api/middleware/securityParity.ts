/**
 * Post-auth security parity enforcement (B10).
 *
 * Applied after req.user is populated. Defaults do not lock anyone out:
 *  - empty admin IP allowlist → skip
 *  - 2FA require toggles default off; enrollment is forced only after enable
 *
 * Enrollment-required sessions may still reach 2FA setup /me /logout /refresh.
 * Admin security-parity is not exempt — enroll first, then change policy.
 */
import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "./auth.js";
import {
  getRequestClientIp,
  getSecurityParitySettings,
  ipMatchesAllowlist,
  isTwoFactorRequiredForRole,
} from "../services/securityParityService.js";

const TWO_FACTOR_ENROLLMENT_CODE = "TWO_FACTOR_ENROLLMENT_REQUIRED";
const ADMIN_IP_DENIED_CODE = "ADMIN_IP_DENIED";

function requestPath(req: Request): string {
  const raw = String(req.originalUrl || req.url || "").split("?")[0];
  return raw.replace(/\/+$/, "") || "/";
}

function isMethodPath(req: Request, method: string, path: string): boolean {
  return req.method.toUpperCase() === method && requestPath(req) === path;
}

function isAdminIpExemptPath(req: Request): boolean {
  return (
    isMethodPath(req, "GET", "/api/auth/me") ||
    isMethodPath(req, "POST", "/api/auth/logout") ||
    isMethodPath(req, "POST", "/api/auth/refresh")
  );
}

function isTwoFactorEnrollmentExemptPath(req: Request): boolean {
  const path = requestPath(req);
  const method = req.method.toUpperCase();
  if (path.startsWith("/api/auth/2fa/setup") && method === "POST") return true;
  if (path.startsWith("/api/auth/2fa/verify") && method === "POST") return true;
  if (isAdminIpExemptPath(req)) return true;
  return false;
}

export function securityParityDeniedBody(code: string, error: string) {
  return {
    error,
    code,
    message: error,
  };
}

/**
 * Returns true when a response was sent (caller must not call next()).
 */
export async function enforceSecurityParity(
  req: AuthenticatedRequest,
  res: Response,
): Promise<boolean> {
  const user = req.user;
  if (!user) return false;
  if (user.isImpersonating) return false;

  let settings;
  try {
    settings = await getSecurityParitySettings();
  } catch (error) {
    console.warn("securityParity: failed to load settings, failing open", error);
    return false;
  }

  if (user.role === "admin" && settings.admin_ip_allowlist.length > 0) {
    const clientIp = getRequestClientIp(req);
    if (!ipMatchesAllowlist(clientIp, settings.admin_ip_allowlist) && !isAdminIpExemptPath(req)) {
      res.status(403).json(
        securityParityDeniedBody(
          ADMIN_IP_DENIED_CODE,
          "Admin access is restricted to the configured IP allowlist.",
        ),
      );
      return true;
    }
  }

  const twoFactorRequired = isTwoFactorRequiredForRole(user.role, settings);
  if (twoFactorRequired && !user.twoFactorEnabled && !isTwoFactorEnrollmentExemptPath(req)) {
    res.status(403).json(
      securityParityDeniedBody(
        TWO_FACTOR_ENROLLMENT_CODE,
        "Two-factor authentication enrollment is required before continuing.",
      ),
    );
    return true;
  }

  return false;
}

export async function securityParityMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const blocked = await enforceSecurityParity(req, res);
    if (!blocked) next();
  } catch (error) {
    console.warn("securityParity middleware failed open", error);
    next();
  }
}
