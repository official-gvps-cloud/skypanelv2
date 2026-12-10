/**
 * Custom-domain hostname validation for the App Platform. Pure functions —
 * unit-tested in tests/unit/platformDomainValidation.test.ts.
 */

export type HostnameValidation =
  | { ok: true; hostname: string }
  | { ok: false; error: string };

/**
 * Normalize + validate a customer-supplied custom hostname. Requires a dot
 * (bare labels like `abc` are not domains), per-label RFC 1035 shape, and
 * 253/63 length caps. Wildcards and underscores are rejected — Caddy blocks
 * them anyway, so fail early with a message the customer can act on.
 */
export function validateCustomHostname(raw: string): HostnameValidation {
  const host = String(raw || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, error: 'Hostname is required' };
  if (host.length > 253) {
    return { ok: false, error: 'Hostname must be 253 characters or fewer' };
  }
  if (!host.includes('.')) {
    return { ok: false, error: 'Enter a fully-qualified domain such as app.example.com' };
  }
  for (const label of host.split('.')) {
    if (!label) return { ok: false, error: 'Hostname contains an empty label ("..")' };
    if (label.length > 63) {
      return { ok: false, error: 'Each hostname label must be 63 characters or fewer' };
    }
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label)) {
      return {
        ok: false,
        error: 'Hostname labels may only contain letters, numbers, and hyphens, and cannot start or end with a hyphen',
      };
    }
  }
  return { ok: true, hostname: host };
}

/**
 * Match a hostname against reserved platform zones (the rDNS base domain and
 * the panel's own host). Returns the matched suffix, or null when the hostname
 * is outside every reserved zone.
 */
export function findReservedHostnameZone(
  hostname: string,
  reservedSuffixes: Array<string | null | undefined>,
): string | null {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host) return null;
  for (const raw of reservedSuffixes) {
    const suffix = String(raw || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (!suffix) continue;
    if (host === suffix || host.endsWith(`.${suffix}`)) return suffix;
  }
  return null;
}
