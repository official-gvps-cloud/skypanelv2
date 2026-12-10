/**
 * Shared rDNS FQDN helper for VPS PTR records and App Platform hostnames.
 * Zone suffix comes from networking_config (admin dashboard) with
 * RDNS_BASE_DOMAIN as seed/fallback. Placeholders never mint hostnames.
 */

import { config } from '../config/index.js';
import { query } from './database.js';

const PLACEHOLDER_SUFFIXES = new Set(['ip.rev.example.com', 'ip.rev.yourdomain.com']);
const RDNS_CACHE_TTL_MS = 30_000;

export function hyphenatedIpv4(ip: string): string {
  return String(ip || '').trim().replace(/\./g, '-');
}

export function normalizeRdnsBase(baseDomain: string | null | undefined): string {
  return String(baseDomain || '').trim().replace(/^\.+|\.+$/g, '').toLowerCase();
}

export function isUsableRdnsBase(baseDomain: string | null | undefined): string | null {
  const base = normalizeRdnsBase(baseDomain);
  if (!base) return null;
  if (PLACEHOLDER_SUFFIXES.has(base.toLowerCase())) return null;
  return base;
}

export function rdnsFqdn(ip: string, baseDomain: string): string {
  const hyphenated = hyphenatedIpv4(ip);
  const base = normalizeRdnsBase(baseDomain);
  if (!hyphenated || !base) {
    throw new Error('rdnsFqdn requires an IPv4 address and RDNS_BASE_DOMAIN');
  }
  return `${hyphenated}.${base}`;
}

export function appPlatformHostname(slug: string, rdnsHostname: string): string {
  const safeSlug = String(slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const host = String(rdnsHostname || '').trim().replace(/^\.+|\.+$/g, '');
  if (!safeSlug || !host) {
    throw new Error('appPlatformHostname requires slug and rdns_hostname');
  }
  return `${safeSlug}.${host}`;
}

export type RdnsBaseSource = 'database' | 'environment' | 'none';

export interface RdnsBaseInspection {
  domain: string | null;
  source: RdnsBaseSource;
}

async function inspectRdnsBaseUncached(): Promise<RdnsBaseInspection> {
  try {
    const result = await query(
      `SELECT rdns_base_domain FROM networking_config ORDER BY updated_at DESC LIMIT 1`,
    );
    const fromDb = isUsableRdnsBase(result.rows[0]?.rdns_base_domain);
    if (fromDb) return { domain: fromDb, source: 'database' };
  } catch {
    // Tests and first-boot without the table fall through to env.
  }
  const fromEnv = isUsableRdnsBase(config.RDNS_BASE_DOMAIN);
  if (fromEnv) return { domain: fromEnv, source: 'environment' };
  return { domain: null, source: 'none' };
}

let cachedRdns: { value: RdnsBaseInspection; expiresAt: number } | null = null;
let inflightRdns: Promise<RdnsBaseInspection> | null = null;

export function invalidateRdnsBaseCache() {
  cachedRdns = null;
}

/**
 * Admin-saved networking_config first, then .env. Cached briefly so provision
 * and the platform toggle do not hit the DB on every call.
 */
export async function inspectRdnsBaseDomain(): Promise<RdnsBaseInspection> {
  if (cachedRdns && cachedRdns.expiresAt > Date.now()) {
    return cachedRdns.value;
  }
  if (!inflightRdns) {
    inflightRdns = inspectRdnsBaseUncached()
      .then((value) => {
        cachedRdns = { value, expiresAt: Date.now() + RDNS_CACHE_TTL_MS };
        return value;
      })
      .finally(() => {
        inflightRdns = null;
      });
  }
  return inflightRdns;
}

export async function resolveRdnsBaseDomain(): Promise<string | null> {
  const inspected = await inspectRdnsBaseDomain();
  return inspected.domain;
}

export async function requireRdnsBaseDomain(): Promise<string> {
  const domain = await resolveRdnsBaseDomain();
  if (!domain) {
    throw new Error('Set an rDNS base domain in Admin → Networking before App Platform can provision');
  }
  return domain;
}
