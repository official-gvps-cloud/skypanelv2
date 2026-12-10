/**
 * Resolve the client-facing base URL to use for payment return URLs,
 * email links, and other cross-origin redirects.
 *
 * Preference order (deployment-authoritative only — never request headers):
 *   1. `CLIENT_URL` environment variable / `config.CLIENT_URL` when set
 *   2. Fallback to `config.CLIENT_URL` default (`http://localhost:5173`) in dev
 *
 * Intentionally does **not** use `Origin`, `X-Forwarded-Host`, or `Host`.
 * Those are client-controlled (or proxy-spoofable) and must not influence
 * PayRam checkout return URLs or other payment redirects (open-redirect / host injection).
 *
 * Centralizing this keeps the payment return-URL builders (payments,
 * organizations, egress) in sync. Production requires a real `CLIENT_URL`
 * via `validateConfig()` (min length ~10).
 */
import type { Request } from "express";
import { config } from "../config/index.js";

// `req` is retained for call-site compatibility; it is not used for host
// resolution (see preference order above).
export function resolveClientBaseUrl(_req?: Request): string {
  const explicit = process.env.CLIENT_URL?.trim();
  if (explicit) {
    return explicit;
  }

  return config.CLIENT_URL;
}
