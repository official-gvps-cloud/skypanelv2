import type { NextFunction, Request, Response } from "express";
import crypto from "crypto";
import { config } from "../config/index.js";
import {
  AUTH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getCsrfCookieOptions,
} from "../lib/authCookies.js";

// Loud one-time startup warning when CSRF protection is disabled. validateConfig
// additionally refuses to boot in production with CSRF_ENFORCE=false.
if (config.CSRF_ENFORCE === false) {
  console.error(
    "[Security] CSRF_ENFORCE=false — CSRF protection is DISABLED. Do NOT use this in production. Set CSRF_ENFORCE=true.",
  );
}

const CSRF_HEADER_NAME = "x-csrf-token";
const CSRF_TTL_MS = 2 * 60 * 60 * 1000;

function isSafeMethod(method: string): boolean {
  return ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

function hasBearerAuth(req: Request): boolean {
  const authHeader = req.headers.authorization;
  return typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ");
}

function hasApiKeyAuth(req: Request): boolean {
  return typeof req.headers["x-api-key"] === "string";
}

function shouldCheckCsrf(req: Request): boolean {
  const hasCookieAuth = Boolean(req.cookies?.[AUTH_COOKIE_NAME]);
  return hasCookieAuth && !hasBearerAuth(req) && !hasApiKeyAuth(req);
}


function getCsrfSecret(): string {
  return config.JWT_SECRET;
}

function signToken(payload: string): string {
  return crypto.createHmac("sha256", getCsrfSecret()).update(payload).digest("hex");
}

function issueToken(): string {
  const nonce = crypto.randomBytes(24).toString("hex");
  const issuedAt = Date.now().toString();
  const payload = `${nonce}.${issuedAt}`;
  const signature = signToken(payload);
  return `${payload}.${signature}`;
}

function isValidToken(token: string): boolean {
  const [nonce, issuedAtRaw, signature] = token.split(".");
  if (!nonce || !issuedAtRaw || !signature) {
    return false;
  }

  const issuedAt = Number(issuedAtRaw);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > CSRF_TTL_MS) {
    return false;
  }

  const payload = `${nonce}.${issuedAtRaw}`;
  const expectedSignature = signToken(payload);
  const signatureBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  // timingSafeEqual throws RangeError when lengths differ; treat as invalid.
  if (signatureBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(signatureBuf, expectedBuf);
}

/**
 * True when the token is past half its TTL. Used to slide the cookie forward
 * once an hour instead of on every GET — re-setting the cookie on every safe
 * request adds a redundant `Set-Cookie` header to each response.
 */
function isTokenStale(token: string): boolean {
  const issuedAtRaw = token.split(".")[1];
  const issuedAt = Number(issuedAtRaw);
  return !Number.isFinite(issuedAt) || Date.now() - issuedAt > CSRF_TTL_MS / 2;
}

function readSubmittedToken(req: Request): string | undefined {
  const headerToken = req.headers[CSRF_HEADER_NAME];
  if (typeof headerToken === "string" && headerToken.length > 0) {
    return headerToken;
  }

  const bodyToken = (req.body as { csrfToken?: string } | undefined)?.csrfToken;
  if (typeof bodyToken === "string" && bodyToken.length > 0) {
    return bodyToken;
  }

  return undefined;
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  const isProduction = config.NODE_ENV === "production";
  const enforce = config.CSRF_ENFORCE !== false;
  const shadowMode = !isProduction && config.CSRF_SHADOW_MODE === true;

  if (isProduction && config.CSRF_SHADOW_MODE) {
    console.error("[Security] CSRF_SHADOW_MODE is enabled in production — ignoring. Shadow mode is only permitted in non-production environments.");
  }

  if (!shouldCheckCsrf(req)) {
    next();
    return;
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;

  if (isSafeMethod(req.method)) {
    // Only emit Set-Cookie when the token is genuinely new or nearing expiry.
    // The frontend reads the token from document.cookie (not from response
    // headers), so skipping the redundant re-set is safe — and it keeps
    // Set-Cookie off most GET responses so the CDN can cache public endpoints.
    const hasFreshToken =
      Boolean(cookieToken) && isValidToken(cookieToken!) && !isTokenStale(cookieToken!);
    if (!hasFreshToken) {
      const token = issueToken();
      res.cookie(CSRF_COOKIE_NAME, token, getCsrfCookieOptions(CSRF_TTL_MS));
      res.setHeader("X-CSRF-Token", token);
    }
    next();
    return;
  }

  const submittedToken = readSubmittedToken(req);
  const valid =
    Boolean(cookieToken) &&
    Boolean(submittedToken) &&
    cookieToken === submittedToken &&
    isValidToken(cookieToken);

  if (valid) {
    next();
    return;
  }

  console.warn("[Security] CSRF validation failed", {
    method: req.method,
    path: req.originalUrl,
    shadowMode,
    enforce,
  });

  if (!enforce || shadowMode) {
    next();
    return;
  }

  res.status(403).json({
    error: "CSRF validation failed",
    code: "CSRF_VALIDATION_FAILED",
  });
}

