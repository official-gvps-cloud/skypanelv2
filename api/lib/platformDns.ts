import { promises as dns } from 'dns';
import { ipv6AddressesEqual, normalizeIpv6Address } from './platformIpv6.js';

function normalizeHost(hostname: string): string {
  return String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
}

export async function resolveHostnameIps(hostname: string): Promise<string[]> {
  const host = normalizeHost(hostname);
  if (!host) return [];
  const ips = new Set<string>();
  try {
    for (const rec of await dns.resolve4(host)) ips.add(rec);
  } catch {
    // NXDOMAIN / SERVFAIL — treat as unresolved
  }
  try {
    for (const rec of await dns.resolve6(host)) ips.add(rec);
  } catch {
    // no AAAA
  }
  try {
    const cnames = await dns.resolveCname(host);
    for (const cname of cnames) {
      try {
        for (const rec of await dns.resolve4(cname)) ips.add(rec);
      } catch {
        // ignore nested lookup failures
      }
      try {
        for (const rec of await dns.resolve6(cname)) ips.add(rec);
      } catch {
        // ignore nested lookup failures
      }
    }
  } catch {
    // no CNAME
  }
  return [...ips];
}

export async function hostnamePointsAtServer(
  hostname: string,
  serverIpv4: string,
  rdnsHostname?: string | null,
  serverIpv6?: string | null,
): Promise<{ ok: boolean; resolved: string[] }> {
  const expectedIp = String(serverIpv4 || '').trim();
  const expectedIpv6 = normalizeIpv6Address(serverIpv6);
  const expectedCname = normalizeHost(rdnsHostname || '');
  const resolved = await resolveHostnameIps(hostname);
  if (expectedIp && resolved.includes(expectedIp)) {
    return { ok: true, resolved };
  }
  if (expectedIpv6 && resolved.some((ip) => ipv6AddressesEqual(ip, expectedIpv6))) {
    return { ok: true, resolved };
  }
  if (expectedCname) {
    try {
      const cnames = await dns.resolveCname(normalizeHost(hostname));
      if (cnames.some((c) => normalizeHost(c) === expectedCname)) {
        return { ok: true, resolved };
      }
    } catch {
      // ignore
    }
  }
  return { ok: false, resolved };
}
