/**
 * Caddyfile token safety for App Platform.
 *
 * Shared by the control plane (reject/strip tenant input) and the agent
 * (skip interpolation) so a username cannot break a `basic_auth` stanza
 * or inject extra directives on reload.
 */

/** Unquoted Caddyfile token + HTTP Basic user-id. Matches varchar(255). */
export const CADDY_BASIC_AUTH_USER_RE = /^[A-Za-z0-9._@+-]{1,255}$/;

/** Hostnames already allowlisted this way in addCustomDomain. */
export const CADDY_HOSTNAME_RE = /^[a-z0-9.-]+$/;

/**
 * Safe as an unquoted Caddyfile token: no whitespace, ASCII controls,
 * or stanza metacharacters. Used for bcrypt hashes (server-generated
 * `$2a$…` / `$2b$…`) that must not be trusted if hostnames.json is stale.
 */
const CADDYFILE_UNSAFE_TOKEN = /[\s#{}()"\\\x00-\x1f\x7f]/;

export function isSafeCaddyBasicAuthUser(value: string): boolean {
  return typeof value === 'string' && CADDY_BASIC_AUTH_USER_RE.test(value);
}

export function isSafeCaddyfileToken(value: string): boolean {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 255
    && !CADDYFILE_UNSAFE_TOKEN.test(value);
}

export function isSafeCaddyHostname(value: string): boolean {
  return typeof value === 'string'
    && value.length >= 3
    && CADDY_HOSTNAME_RE.test(value);
}
