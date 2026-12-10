import type { Request, Response, NextFunction } from 'express';
import { getClientIP } from '../lib/ipDetection.js';
import { getActiveFraudIpDecision } from '../services/fraudIpDecisionService.js';
import { wantsJson } from '../lib/contentType.js';
import { config } from '../config/index.js';

/**
 * Fraud source-block gate
 *
 * Runs on every request (API + SPA) as early as possible:
 *   1. Allowlisted paths (health, /blocked, assets) always pass.
 *   2. Trusted FraudLabsPro IP decisions always pass (admin recovery).
 *   3. Blocked FraudLabsPro IP decisions → reject.
 *
 * FraudLabsPro HTTP screening is only used on register + wallet payment
 * top-offs, not on this hot path.
 *
 * Reject shape (content-negotiated):
 *   - API client → 403 { error, code:'fraud_blocked', reason, message }
 *   - browser    → 302 /blocked?reason=<encoded>
 *
 * Login is NOT exempt. Operators should keep a trusted IP decision in place so
 * a bad blocked-IP entry cannot lock them out.
 *
 * Fail-closed (FRAUD_GATE_FAIL_CLOSED, default true in production):
 * missing client IP or unexpected gate errors → deny (except allowlist).
 * Fail-open (false): missing IP / thrown errors pass through.
 */

/**
 * Paths the gate must NOT enforce on, so blocked users can still see the
 * explanatory page and health probes succeed. Login is intentionally NOT here.
 *
 * Critical: `/blocked` alone is not enough. The SPA hard-redirect loads
 * theme-init.js + JS/CSS chunks; if those are gated, the page renders without
 * the `.dark` class → unstyled light/white shell. Keep static shell assets open.
 */
const ALLOWED_API_PREFIXES = [
  '/api/health',
  '/api/site-status',
  // ThemeProvider fetches brand CSS vars; blocked shell still needs them.
  '/api/theme',
  // App Platform agent enroll/bootstrap from Linode IPs (enroll-token auth).
  '/api/platform/agent',
  // Guest ticket email-link return (token is the secret).
  '/api/support/guest',
];

/**
 * Method-scoped allowlist — paths that are open only for read-only methods.
 *
 * /api/contact/config is the SPA's public contact-page configuration
 * (categories, methods, availability). The write side (POST /api/contact,
 * the contact-form submit) is intentionally NOT allowlisted so blocked IPs
 * cannot use the public form to exfiltrate mail/email or burn SMTP quota.
 */
const ALLOWED_API_GET_PATHS = ['/api/contact/config', '/api/pricing/fx'];
const ALLOWED_API_POST_PATHS = [
  '/api/platform/github/webhook',
  // PayRam crypto payment webhook — HMAC-authenticated, carries its own rate
  // limiter; the PayRam server's IP must not be fraud-gated or deposits stall.
  '/api/payments/payram/webhook',
];

/**
 * POST-only prefix allowlist — dynamic public write endpoints whose path
 * contains a UUID. Hosted CI runners (Azure/AWS/GitHub Actions IPs) frequently
 * land in VPN/proxy lists; without this their deploy pings would be silently
 * gated. Both endpoints carry their own auth (HMAC signature / hashed token)
 * and their own rate limiter, and neither can exfiltrate data.
 */
const ALLOWED_API_POST_PREFIXES = ['/api/platform/deploy/'];

/** Non-API (SPA / asset) paths that must remain reachable while blocked. */
const ALLOWED_PUBLIC_PREFIXES = [
  '/blocked',
  '/maintenance',
  '/assets/',
  '/favicon',
  '/index.html',
  // Dark-mode FOUC fix — public/theme-init.js (must run before React)
  '/theme-init.js',
  '/site.webmanifest',
  '/apple-touch-icon',
  '/web-app-manifest',
  // Guest ticket SPA (email-link return) — API is allowlisted separately.
  '/support/guest',
];

/**
 * Vite-only module graph prefixes. Allowlisted in non-production so the
 * /blocked shell can hydrate under `vite`/`npm run dev`. Never open these in
 * production (would expose source trees if something mis-routes).
 */
const VITE_DEV_PUBLIC_PREFIXES = [
  '/src/',
  '/@vite',
  '/@react-refresh',
  '/@fs/',
  '/node_modules/',
  '/.vite/',
];

/** Root-level static files (prod chunks, fonts, icons) by extension. */
const STATIC_ASSET_EXT =
  /\.(?:js|mjs|cjs|css|map|woff2?|ttf|eot|otf|png|jpe?g|gif|svg|webp|ico|webmanifest|json)$/i;

function isAllowlisted(method: string, path: string): boolean {
  if (ALLOWED_API_PREFIXES.some((p) => path === p || path.startsWith(p + '/') || path.startsWith(p + '?'))) {
    return true;
  }
  if (ALLOWED_PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p))) {
    return true;
  }
  // Vite HMR / module graph — non-production only (M11).
  if (config.NODE_ENV !== 'production') {
    if (VITE_DEV_PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p))) {
      return true;
    }
  }
  // GET-only allowlist for public read endpoints reachable on a fresh page
  // load before any auth state exists. Non-GET methods (POST/PUT/DELETE/PATCH)
  // to these paths are NOT allowlisted — they go through the gate.
  if (method === 'GET' && ALLOWED_API_GET_PATHS.includes(path)) {
    return true;
  }
  if (method === 'POST' && ALLOWED_API_POST_PATHS.includes(path)) {
    return true;
  }
  if (method === 'POST' && ALLOWED_API_POST_PREFIXES.some((p) => path.startsWith(p))) {
    return true;
  }
  // e.g. /theme-init.js, hashed root assets if any — never HTML document routes
  if (STATIC_ASSET_EXT.test(path) && !path.endsWith('.html')) {
    return true;
  }
  return false;
}

function rejectBlocked(req: Request, res: Response, reason: string): void {
  if (wantsJson(req)) {
    res.status(403).json({
      error: 'Access blocked',
      code: 'fraud_blocked',
      reason,
      message: reason,
    });
    return;
  }
  res.redirect(302, `/blocked?reason=${encodeURIComponent(reason)}`);
}

function failClosedEnabled(): boolean {
  return Boolean(config.FRAUD_GATE_FAIL_CLOSED);
}

export async function fraudGate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (isAllowlisted(req.method, req.path)) {
      next();
      return;
    }

    const { ip } = getClientIP(req);
    if (!ip) {
      if (failClosedEnabled()) {
        console.warn('fraudGate: missing client IP (fail-closed)');
        rejectBlocked(req, res, 'Access blocked by security policy');
        return;
      }
      next();
      return;
    }

    // Trusted IPs always pass. Blocked decisions reject. No decision continues.
    try {
      const decision = await getActiveFraudIpDecision(ip);
      if (decision?.decision === 'trusted') {
        next();
        return;
      }
      if (decision?.decision === 'blocked') {
        const reason = decision.reason ?? 'Access blocked by security policy';
        rejectBlocked(req, res, reason);
        return;
      }
    } catch (ruleError) {
      console.error('fraudGate decision lookup error:', ruleError);
      if (failClosedEnabled()) {
        rejectBlocked(req, res, 'Access blocked by security policy');
        return;
      }
    }

    next();
  } catch (error) {
    console.error('fraudGate error:', error);
    if (failClosedEnabled()) {
      // Fail closed in production (default) — deny rather than bypass the gate.
      rejectBlocked(req, res, 'Access blocked by security policy');
      return;
    }
    // Fail open when explicitly disabled (local/dev convenience).
    console.error('fraudGate error (failing open):', error);
    next();
  }
}
