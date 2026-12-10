/**
 * Browser cookie names + options for SkyPanel session auth.
 *
 * Names are project-prefixed so other local apps on `localhost:<port>`
 * (browsers ignore port for cookies) cannot overwrite our JWT/CSRF cookies.
 *
 * Auth cookie maxAge tracks `JWT_EXPIRES_IN` so the browser jar and JWT
 * lifetime stay aligned under the sliding-session model (/me + /refresh).
 */
import type { CookieOptions } from "express";
import { config } from "../config/index.js";

/** HttpOnly JWT session cookie (login / refresh / impersonation). */
export const AUTH_COOKIE_NAME = "skypanel_auth_token";

/** Double-submit CSRF cookie (readable by JS; paired with X-CSRF-Token). */
export const CSRF_COOKIE_NAME = "skypanel_csrf_token";

/**
 * Anonymous support-chat session cookie. Issued by GET /api/support/chat/status;
 * required on POST /api/support/chat so bots cannot burn Z.AI quota without a
 * prior same-origin GET (credentials: include).
 */
export const SUPPORT_CHAT_SESSION_COOKIE = "skypanel_support_chat_session";

/** Pre-rename names — cleared on logout only so leftover jar entries die. */
export const LEGACY_AUTH_COOKIE_NAME = "auth_token";
export const LEGACY_CSRF_COOKIE_NAME = "csrf_token";

/** Fallback when JWT_EXPIRES_IN is unset/unparseable (matches config default). */
const DEFAULT_AUTH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Support chat anonymous session lifetime (7 days). */
const SUPPORT_CHAT_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Parse a jwt.sign-style duration string (e.g. "24h", "7d", "30m", "3600")
 * into milliseconds. Plain numbers are treated as seconds (jsonwebtoken's
 * numeric-string semantics). Returns null if the value can't be parsed.
 */
export function parseJwtDurationToMs(value: string | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = /^(\d+)\s*(d|h|m|s|ms)?$/i.exec(trimmed);
  if (match) {
    const num = parseInt(match[1], 10);
    switch ((match[2] || "s").toLowerCase()) {
      case "d":
        return num * 24 * 60 * 60 * 1000;
      case "h":
        return num * 60 * 60 * 1000;
      case "m":
        return num * 60 * 1000;
      case "s":
        return num * 1000;
      case "ms":
        return num;
      default:
        return num * 1000;
    }
  }
  const asSeconds = Number(trimmed);
  if (!Number.isNaN(asSeconds) && Number.isFinite(asSeconds)) {
    return asSeconds * 1000;
  }
  return null;
}

/** Cookie maxAge for the auth JWT — derived from config.JWT_EXPIRES_IN. */
export function getAuthCookieMaxAgeMs(): number {
  return parseJwtDurationToMs(config.JWT_EXPIRES_IN) ?? DEFAULT_AUTH_MAX_AGE_MS;
}

export function getAuthCookieOptions(): CookieOptions {
  const isProduction = config.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: getAuthCookieMaxAgeMs(),
  };
}

/** Options for clearCookie — same attributes as set, without maxAge. */
export function getAuthClearCookieOptions(): CookieOptions {
  const { maxAge: _maxAge, ...rest } = getAuthCookieOptions();
  return rest;
}

export function getCsrfCookieOptions(maxAgeMs: number): CookieOptions {
  const isProduction = config.NODE_ENV === "production";
  return {
    httpOnly: false,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeMs,
  };
}

/** Options for the anonymous support-chat session cookie. */
export function getSupportChatSessionCookieOptions(): CookieOptions {
  const isProduction = config.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: SUPPORT_CHAT_SESSION_MAX_AGE_MS,
  };
}
