import type { Request } from 'express';

/**
 * Decide whether a request wants a JSON response (API client) vs an HTML page
 * (browser). Used by the fraud source-block gate to pick the reject shape:
 *
 *   - JSON client  → 403 { error, code:'fraud_blocked', reason, message }
 *   - browser      → 302 redirect to /blocked?reason=<encoded>
 *
 * Heuristic (in priority order):
 *   1. Explicit `X-Requested-With: fetch` (the SPA apiClient sets this).
 *   2. API-key or Bearer auth header present → API client.
 *   3. `Accept` header explicitly lists `application/json` (and no text/html).
 *   4. `Accept` does not include `text/html` at all → treat as API/machine.
 *   5. Otherwise → browser.
 */
export function wantsJson(req: Request): boolean {
  const headers = req.headers ?? {};

  const xrw = String(headers['x-requested-with'] ?? '').toLowerCase();
  if (xrw === 'fetch' || xrw === 'xmlhttprequest') return true;

  if (headers['x-api-key']) return true;
  const auth = String(headers['authorization'] ?? '');
  if (auth.startsWith('Bearer ')) return true;

  const accept = String(headers['accept'] ?? '').toLowerCase();
  if (accept.includes('application/json') && !accept.includes('text/html')) return true;
  if (!accept.includes('text/html')) return true;

  return false;
}
