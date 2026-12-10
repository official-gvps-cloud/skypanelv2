/**
 * App Platform IPv6 helpers. Reuses Linode's instance SLAAC / range payload —
 * we do not invent a second IPAM. Public address for AAAA / verify is the
 * SLAAC address (same string Linode puts on GET /linode/instances/:id.ipv6).
 */

import { expandIPv6 } from './ipv6.js';

export function normalizeIpv6Address(value: unknown): string | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const bare = raw.split('/')[0].trim();
  if (!bare.includes(':')) return null;
  if (expandIPv6(bare) === null) return null;
  return bare;
}

/** Linode instance.ipv6 is typically "2600:3c00::f03c:91ff:fe24:3a2f/64". */
export function publicIpv6FromLinodeInstance(instance: { ipv6?: unknown } | null | undefined): string | null {
  return normalizeIpv6Address(instance?.ipv6);
}

export function publicIpv6FromInstanceIps(
  ipPayload: { ipv6?: Record<string, unknown> | null } | null | undefined,
): string | null {
  const ipv6 = ipPayload?.ipv6;
  if (!ipv6 || typeof ipv6 !== 'object') return null;
  const slaac = ipv6.slaac as { address?: unknown } | undefined;
  return normalizeIpv6Address(slaac?.address);
}

export function ipv6AddressesEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = expandIPv6(String(a || ''));
  const right = expandIPv6(String(b || ''));
  if (left === null || right === null) return false;
  return left === right;
}
