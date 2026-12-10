/**
 * Require HTTPS Middleware
 *
 * Enforces HTTPS connections in production with HSTS headers.
 *
 * Trust model for X-Forwarded-* headers:
 *   - Only honor X-Forwarded-Proto / X-Forwarded-Host when the immediate
 *     peer socket address is a trusted proxy (loopback / RFC1918 / link-local
 *     per isTrustedProxy). Direct clients can spoof these headers.
 *   - Redirect host prefers config.CLIENT_URL, then trusted X-Forwarded-Host,
 *     then the direct Host header — never untrusted X-Forwarded-Host alone.
 */

import { Request, Response, NextFunction } from 'express';
import { config } from '../config/index.js';
import { isTrustedProxy } from '../lib/ipDetection.js';
import { isLoopbackHost, getRequestDirectHostname } from './hostUtils.js';

interface RequireHttpsOptions {
  maxAge?: number;
  includeSubDomains?: boolean;
  preload?: boolean;
  forwardedProtoHeader?: string;
  trustProxy?: boolean;
}

const DEFAULT_MAX_AGE = 31536000;

function isValidMaxAge(maxAge: number): boolean {
  return Number.isInteger(maxAge) && maxAge > 0 && maxAge <= 63072000;
}

function buildHSTSHeader(options: RequireHttpsOptions): string {
  const parts: string[] = [`max-age=${options.maxAge || DEFAULT_MAX_AGE}`];
  if (options.includeSubDomains !== false) {
    parts.push('includeSubDomains');
  }
  if (options.preload === true) {
    parts.push('preload');
  }
  return parts.join('; ');
}

/** Immediate TCP peer (the reverse proxy or the client). */
function getPeerSocketAddress(req: Request): string {
  return (
    (req.socket as { remoteAddress?: string } | undefined)?.remoteAddress ||
    (req.connection as { remoteAddress?: string } | undefined)?.remoteAddress ||
    ''
  );
}

function isPeerTrustedProxy(req: Request): boolean {
  return isTrustedProxy(getPeerSocketAddress(req));
}

function headerString(
  value: string | string[] | undefined
): string | undefined {
  if (value == null) return undefined;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return undefined;
  // Multi-hop proxies may send comma-separated values; use the first hop.
  return raw.split(',')[0]?.trim() || undefined;
}

function isSecureRequest(req: Request, options: RequireHttpsOptions): boolean {
  if (req.secure) {
    return true;
  }
  if (req.protocol === 'https') {
    return true;
  }

  // Only honor X-Forwarded-Proto when the immediate peer is a trusted proxy.
  // An untrusted client can forge this header to bypass the HTTPS redirect.
  if (options.trustProxy !== false && isPeerTrustedProxy(req)) {
    const headerName = options.forwardedProtoHeader || 'X-Forwarded-Proto';
    const forwardedProto = headerString(req.headers[headerName.toLowerCase()]);
    if (forwardedProto && forwardedProto.toLowerCase() === 'https') {
      return true;
    }
  }

  return false;
}

/**
 * Build the HTTPS redirect Location.
 * Host resolution order:
 *   1. config.CLIENT_URL host (deployment-authoritative)
 *   2. X-Forwarded-Host only if the immediate peer is a trusted proxy
 *   3. Direct Host header / req.hostname (never spoofable X-Forwarded-Host)
 */
function buildRedirectUrl(req: Request): string {
  let host: string | undefined;

  try {
    const clientHost = new URL(config.CLIENT_URL).host;
    if (clientHost) {
      host = clientHost;
    }
  } catch {
    // Invalid CLIENT_URL — fall through to request headers.
  }

  if (!host && isPeerTrustedProxy(req)) {
    const forwardedHost = headerString(req.headers['x-forwarded-host']);
    if (forwardedHost) {
      host = forwardedHost;
    }
  }

  if (!host) {
    host =
      headerString(req.headers.host) ||
      req.hostname ||
      'localhost';
  }

  const url = new URL(req.originalUrl || req.url || '/', `https://${host}`);
  return url.toString();
}

export function requireHttps(options: RequireHttpsOptions = {}) {
  if (options.maxAge !== undefined && !isValidMaxAge(options.maxAge)) {
    throw new Error(`Invalid maxAge: ${options.maxAge}`);
  }

  const hstsHeader = buildHSTSHeader(options);
  const trustProxy =
    options.trustProxy !== false && process.env.NODE_ENV === 'production';

  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV !== 'production') {
      return next();
    }

    // Local production smoke tests use HTTP on loopback; do not hard-redirect
    // those requests to HTTPS when no local TLS endpoint exists.
    // Use the direct Host header (not X-Forwarded-Host) to avoid spoofing.
    if (isLoopbackHost(getRequestDirectHostname(req))) {
      return next();
    }

    if (isSecureRequest(req, { ...options, trustProxy })) {
      res.setHeader('Strict-Transport-Security', hstsHeader);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('X-XSS-Protection', '1; mode=block');
      return next();
    }

    const httpsUrl = buildRedirectUrl(req);
    const statusCode = req.method === 'GET' ? 301 : 307;

    res.setHeader('Strict-Transport-Security', hstsHeader);
    res.setHeader('Location', httpsUrl);

    return res.status(statusCode).send({
      error: 'Please use HTTPS',
      message: 'This server requires HTTPS connections',
      redirect: httpsUrl
    });
  };
}

export function hstsOnly(options: RequireHttpsOptions = {}) {
  if (options.maxAge !== undefined && !isValidMaxAge(options.maxAge)) {
    throw new Error(`Invalid maxAge: ${options.maxAge}`);
  }

  const hstsHeader = buildHSTSHeader(options);

  return (_req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV !== 'production') {
      return next();
    }

    res.setHeader('Strict-Transport-Security', hstsHeader);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');

    next();
  };
}

export const requireHttpsMiddleware = requireHttps({
  maxAge: DEFAULT_MAX_AGE,
  includeSubDomains: true,
  preload: false
});

export const hstsOnlyMiddleware = hstsOnly({
  maxAge: DEFAULT_MAX_AGE,
  includeSubDomains: true,
  preload: false
});

export default requireHttps;
