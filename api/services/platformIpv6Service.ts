/**
 * App Platform IPv6 — read Linode's instance assignment (SLAAC) and persist
 * it on platform_servers.ipv6. Assign uses the same linodeService.allocateIP
 * path as admin IPAM. No second inventory table.
 */

import { query } from '../lib/database.js';
import { scrubProviderErrorMessage } from '../lib/errorHandling.js';
import {
  publicIpv6FromInstanceIps,
  publicIpv6FromLinodeInstance,
} from '../lib/platformIpv6.js';
import { logActivity } from './activityLogger.js';
import { linodeService } from './linodeService.js';
import { PlatformAppError } from './platformAppService.js';

export type PlatformIpv6Networking = {
  ipv6: string | null;
  slaac: { address: string | null; prefix: number | null; gateway: string | null; rdns: string | null } | null;
  linkLocal: { address: string | null; prefix: number | null } | null;
  ranges: Array<{ range: string | null; prefix: number | null }>;
  assignable: boolean;
};

function linodeIdFromServer(server: { provider_instance_id?: unknown }): number {
  const id = Number(server.provider_instance_id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new PlatformAppError('Server is still provisioning', 409);
  }
  return id;
}

function mapSlaac(entry: any): PlatformIpv6Networking['slaac'] {
  if (!entry || typeof entry !== 'object') return null;
  const address = typeof entry.address === 'string' && entry.address.includes(':') ? entry.address : null;
  if (!address) return null;
  return {
    address,
    prefix: typeof entry.prefix === 'number' ? entry.prefix : null,
    gateway: typeof entry.gateway === 'string' ? entry.gateway : null,
    rdns: typeof entry.rdns === 'string' ? entry.rdns : null,
  };
}

/**
 * Point the SLAAC IPv6 PTR at the same hostname as IPv4.
 * Never throws — Linode rejects a PTR whose forward name has no matching AAAA.
 */
export async function setPlatformServerIpv6Rdns(opts: {
  linodeId: number;
  hostname: string;
}): Promise<string | null> {
  const hostname = String(opts.hostname || '').trim().replace(/^\.+|\.+$/g, '').toLowerCase();
  if (!hostname) return null;
  try {
    const ips = await linodeService.getLinodeInstanceIPs(opts.linodeId);
    const slaac = typeof (ips as any)?.ipv6?.slaac?.address === 'string'
      ? String((ips as any).ipv6.slaac.address)
      : null;
    if (!slaac || !slaac.includes(':')) return null;
    const current = typeof (ips as any)?.ipv6?.slaac?.rdns === 'string'
      ? String((ips as any).ipv6.slaac.rdns).replace(/\.$/, '').toLowerCase()
      : '';
    if (current === hostname) return slaac;
    await linodeService.updateIPAddressReverseDNS(slaac, hostname);
    return slaac;
  } catch (err) {
    console.warn('App Platform IPv6 rDNS skipped:', (err as Error).message);
    return null;
  }
}

export async function persistPlatformServerIpv6(serverId: string, ipv6: string | null): Promise<void> {
  if (!ipv6) return;
  await query(
    `UPDATE platform_servers SET ipv6 = $2::inet, updated_at = now() WHERE id = $1`,
    [serverId, ipv6],
  );
}

export async function refreshPlatformServerIpv6FromLinode(opts: {
  serverId: string;
  linodeId: number;
}): Promise<string | null> {
  let ipv6: string | null = null;
  try {
    const ips = await linodeService.getLinodeInstanceIPs(opts.linodeId);
    ipv6 = publicIpv6FromInstanceIps(ips);
  } catch {
    // fall through to instance detail
  }
  if (!ipv6) {
    const instance = await linodeService.getLinodeInstance(opts.linodeId);
    ipv6 = publicIpv6FromLinodeInstance(instance);
  }
  await persistPlatformServerIpv6(opts.serverId, ipv6);
  return ipv6;
}

export async function getPlatformServerIpv6(opts: {
  serverId: string;
  organizationId: string;
}): Promise<{ ipv6: string | null; networking: PlatformIpv6Networking }> {
  const server = (await query(
    `SELECT id, organization_id, provider_instance_id, ipv6::text AS ipv6
     FROM platform_servers WHERE id = $1 AND organization_id = $2`,
    [opts.serverId, opts.organizationId],
  )).rows[0];
  if (!server) throw new PlatformAppError('Server not found', 404);

  const stored = typeof server.ipv6 === 'string' && server.ipv6.includes(':') ? server.ipv6 : null;
  const linodeId = Number(server.provider_instance_id);
  if (!Number.isInteger(linodeId) || linodeId <= 0) {
    return {
      ipv6: stored,
      networking: { ipv6: stored, slaac: null, linkLocal: null, ranges: [], assignable: false },
    };
  }

  try {
    const ips = await linodeService.getLinodeInstanceIPs(linodeId);
    const slaac = mapSlaac((ips as any)?.ipv6?.slaac);
    const link = (ips as any)?.ipv6?.link_local;
    const linkLocal = link?.address
      ? { address: String(link.address), prefix: typeof link.prefix === 'number' ? link.prefix : null }
      : null;
    const rangesRaw = Array.isArray((ips as any)?.ipv6?.global)
      ? (ips as any).ipv6.global
      : Array.isArray((ips as any)?.ipv6?.ranges)
        ? (ips as any).ipv6.ranges
        : [];
    const ranges = rangesRaw
      .filter((r: any) => r && (r.range || r.prefix != null))
      .map((r: any) => ({
        range: typeof r.range === 'string' ? r.range : null,
        prefix: typeof r.prefix === 'number' ? r.prefix : null,
      }));
    const live = publicIpv6FromInstanceIps(ips) || slaac?.address || stored;
    if (live && live !== stored) {
      await persistPlatformServerIpv6(opts.serverId, live);
    }
    return {
      ipv6: live,
      networking: {
        ipv6: live,
        slaac,
        linkLocal,
        ranges,
        assignable: !live,
      },
    };
  } catch (err) {
    console.warn('App Platform IPv6 fetch failed:', (err as Error).message);
    return {
      ipv6: stored,
      networking: { ipv6: stored, slaac: null, linkLocal: null, ranges: [], assignable: !stored },
    };
  }
}

export async function assignPlatformServerIpv6(opts: {
  serverId: string;
  organizationId: string;
  userId: string;
}): Promise<{ ipv6: string; networking: PlatformIpv6Networking }> {
  const server = (await query(
    `SELECT id, organization_id, provider_instance_id, label, ipv6::text AS ipv6, rdns_hostname
     FROM platform_servers WHERE id = $1 AND organization_id = $2`,
    [opts.serverId, opts.organizationId],
  )).rows[0];
  if (!server) throw new PlatformAppError('Server not found', 404);
  const linodeId = linodeIdFromServer(server);

  const current = await getPlatformServerIpv6({
    serverId: opts.serverId,
    organizationId: opts.organizationId,
  });
  if (current.ipv6) {
    throw new PlatformAppError('This server already has a public IPv6 address', 409);
  }

  try {
    await linodeService.allocateIP({
      linode_id: linodeId,
      public: true,
      type: 'ipv6',
    });
  } catch (err) {
    const message = scrubProviderErrorMessage((err as Error).message) || 'Could not assign IPv6';
    throw new PlatformAppError(message, 502);
  }

  const refreshed = await refreshPlatformServerIpv6FromLinode({
    serverId: opts.serverId,
    linodeId,
  });
  if (!refreshed) {
    throw new PlatformAppError(
      'The IPv6 request was accepted but no public address is visible yet. Refresh in a moment.',
      502,
    );
  }

  if (server.rdns_hostname) {
    await setPlatformServerIpv6Rdns({ linodeId, hostname: String(server.rdns_hostname) });
  }

  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.server.ipv6_assigned',
    entityType: 'platform_server',
    entityId: opts.serverId,
    message: `Assigned IPv6 ${refreshed} on ${server.label}`,
    status: 'success',
    metadata: { ipv6: refreshed, rdns_hostname: server.rdns_hostname || null },
  });

  const next = await getPlatformServerIpv6({
    serverId: opts.serverId,
    organizationId: opts.organizationId,
  });
  return { ipv6: refreshed, networking: next.networking };
}
