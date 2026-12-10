/**
 * Shared Linode Cloud Firewall helpers for customer VPS and App Platform.
 *
 * Uses POST/GET/PUT /networking/firewalls and instance attach/list — never
 * the beta /networking/firewalls/templates catalog. That templates API is
 * for Linode interface presets (vpc/public) and cannot create or edit a
 * customer's own rules.
 */

import { isIP } from 'node:net';
import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import { isPlatformIncludedConfig } from '../lib/platformInstance.js';
import { linodeService } from './linodeService.js';

export class CustomerFirewallError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CustomerFirewallError';
    this.statusCode = statusCode;
  }
}

export type FirewallRule = {
  protocol: string;
  ports?: string;
  addresses?: { ipv4?: string[]; ipv6?: string[] };
  action: 'ACCEPT' | 'DROP';
  label?: string;
  description?: string;
};

export type FirewallRuleset = {
  inbound_policy: 'ACCEPT' | 'DROP';
  outbound_policy: 'ACCEPT' | 'DROP';
  inbound: FirewallRule[];
  outbound: FirewallRule[];
};

export const DEFAULT_INBOUND_RULES: FirewallRule[] = [
  { protocol: 'TCP', ports: '22', addresses: { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] }, action: 'ACCEPT', label: 'ssh' },
  { protocol: 'TCP', ports: '80', addresses: { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] }, action: 'ACCEPT', label: 'http' },
  { protocol: 'TCP', ports: '443', addresses: { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] }, action: 'ACCEPT', label: 'https' },
];

/** Default inbound TCP ports seeded on new firewalls (SSH, HTTP, HTTPS). Customers may remove and restore them. */
export const PLATFORM_PROTECTED_INBOUND_PORTS = [22, 80, 443];

/** Linode Cloud Firewall rule labels: 3–32 chars, letter first, no consecutive -/_ . */
export const FIREWALL_RULE_LABEL_PATTERN = /^[a-zA-Z]((?![_-]{2})[a-zA-Z0-9-_])+$/;

/** Linode Cloud Firewall object labels use the same pattern as rule labels. */
export const FIREWALL_LABEL_PATTERN = FIREWALL_RULE_LABEL_PATTERN;

export const MAX_FIREWALL_RULES = 25;
export const MAX_FIREWALL_ADDRESSES_PER_RULE = 255;

export type CreateFirewallDeviceInput = {
  type: 'vps' | 'platform';
  id: string;
};

export type OrgFirewallDevice = {
  deviceId: number;
  type: 'vps' | 'platform';
  serverId: string;
  serverLabel: string;
  linodeId: number;
};

export type OrgFirewallListItem = {
  id: number;
  label: string;
  status: string;
  rules: FirewallRuleset;
  devices: OrgFirewallDevice[];
  unattached: boolean;
  created?: string;
  updated?: string;
};

export type ResolvedOrgDevice = {
  type: 'vps' | 'platform';
  serverId: string;
  serverLabel: string;
  linodeId: number;
  tag: string;
};

export function parsePortSpec(ports: string | undefined | null): number[] {
  const out: number[] = [];
  const raw = String(ports || '').trim();
  if (!raw) return out;
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const range = token.split('-');
    if (range.length === 2) {
      const start = Number(range[0]);
      const end = Number(range[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > 65535 || start > end) {
        continue;
      }
      for (let p = start; p <= end; p += 1) out.push(p);
      continue;
    }
    const n = Number(token);
    if (Number.isInteger(n) && n >= 1 && n <= 65535) out.push(n);
  }
  return out;
}

export function ruleCoversTcpPort(rule: FirewallRule, port: number): boolean {
  if (String(rule.action || '').toUpperCase() !== 'ACCEPT') return false;
  if (String(rule.protocol || '').toUpperCase() !== 'TCP') return false;
  return parsePortSpec(rule.ports).includes(port);
}

export function assertProtectedInboundKept(inbound: FirewallRule[], protectedPorts: number[]): void {
  for (const port of protectedPorts) {
    if (!inbound.some((rule) => ruleCoversTcpPort(rule, port))) {
      throw new CustomerFirewallError(
        `Inbound TCP ${port} ACCEPT is required and cannot be removed`,
      );
    }
  }
}

export function missingDefaultInboundRules(inbound: FirewallRule[]): FirewallRule[] {
  return DEFAULT_INBOUND_RULES.filter((preset) => {
    const port = Number(preset.ports);
    return !inbound.some((rule) => ruleCoversTcpPort(rule, port));
  });
}

export function parseAddressList(value: unknown): string[] {
  if (typeof value === 'string') {
    return value.split(/[,\s]+/).map((token) => token.trim()).filter(Boolean);
  }
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    out.push(...parseAddressList(item));
  }
  return out;
}

function splitCidr(token: string): { addr: string; prefix?: string } {
  const slash = token.lastIndexOf('/');
  if (slash <= 0) return { addr: token };
  return { addr: token.slice(0, slash), prefix: token.slice(slash + 1) };
}

export function isValidFirewallAddress(token: string, family: 'ipv4' | 'ipv6'): boolean {
  const { addr, prefix } = splitCidr(token.trim());
  if (family === 'ipv4') {
    if (isIP(addr) !== 4) return false;
    if (prefix === undefined) return true;
    const n = Number(prefix);
    return Number.isInteger(n) && n >= 0 && n <= 32;
  }
  if (isIP(addr) !== 6) return false;
  if (prefix === undefined) return true;
  const n = Number(prefix);
  return Number.isInteger(n) && n >= 0 && n <= 128;
}

export function parseFirewallAddresses(body: any): { ipv4?: string[]; ipv6?: string[] } {
  const ipv4Raw = body?.addresses?.ipv4 ?? body?.ipv4;
  const ipv6Raw = body?.addresses?.ipv6 ?? body?.ipv6;
  const ipv4 = parseAddressList(ipv4Raw);
  const ipv6 = parseAddressList(ipv6Raw);
  if (ipv4.length === 0 && ipv6.length === 0) {
    return { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] };
  }
  for (const addr of ipv4) {
    if (!isValidFirewallAddress(addr, 'ipv4')) {
      throw new CustomerFirewallError(`Invalid IPv4 address or CIDR: ${addr}`);
    }
  }
  for (const addr of ipv6) {
    if (!isValidFirewallAddress(addr, 'ipv6')) {
      throw new CustomerFirewallError(`Invalid IPv6 address or CIDR: ${addr}`);
    }
  }
  return {
    ...(ipv4.length ? { ipv4 } : {}),
    ...(ipv6.length ? { ipv6 } : {}),
  };
}

export function parseFirewallRuleLabel(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const label = String(value).trim();
  if (!label) return undefined;
  if (label.length < 3 || label.length > 32) {
    throw new CustomerFirewallError('Rule label must be 3–32 characters');
  }
  if (!FIREWALL_RULE_LABEL_PATTERN.test(label)) {
    throw new CustomerFirewallError(
      'Rule label must start with a letter and use only letters, numbers, hyphens, or underscores (no consecutive -- or __)',
    );
  }
  return label;
}

export function uniqueRuleLabel(desired: string | undefined, taken: Iterable<string>): string | undefined {
  if (!desired) return undefined;
  const used = new Set(Array.from(taken).filter(Boolean));
  if (!used.has(desired)) return desired;
  for (let i = 2; i <= 99; i += 1) {
    const suffix = `-${i}`;
    const candidate = `${desired.slice(0, 32 - suffix.length)}${suffix}`;
    if (
      candidate.length >= 3
      && candidate.length <= 32
      && FIREWALL_RULE_LABEL_PATTERN.test(candidate)
      && !used.has(candidate)
    ) {
      return candidate;
    }
  }
  return undefined;
}

export function parseFirewallRule(body: any): FirewallRule {
  const protocol = String(body?.protocol || 'TCP').toUpperCase();
  const action = String(body?.action || 'ACCEPT').toUpperCase() === 'DROP' ? 'DROP' : 'ACCEPT';
  const ports = String(body?.ports || '').trim();
  if (!['TCP', 'UDP', 'ICMP', 'IPENCAP'].includes(protocol)) {
    throw new CustomerFirewallError('protocol must be TCP, UDP, ICMP, or IPENCAP');
  }
  if (protocol !== 'ICMP' && protocol !== 'IPENCAP' && !ports) {
    throw new CustomerFirewallError('ports is required');
  }
  return {
    protocol,
    ports: protocol === 'ICMP' || protocol === 'IPENCAP' ? undefined : ports,
    action,
    label: parseFirewallRuleLabel(body?.label),
    description: body?.description ? String(body.description).slice(0, 100) : undefined,
    addresses: parseFirewallAddresses(body),
  };
}

export function parseFirewallRuleset(body: any): FirewallRuleset {
  const inbound = Array.isArray(body?.inbound) ? body.inbound.map(parseFirewallRule) : [];
  const outbound = Array.isArray(body?.outbound) ? body.outbound.map(parseFirewallRule) : [];
  assertRuleCountLimit(inbound, outbound);
  return {
    inbound_policy: String(body?.inbound_policy || 'DROP').toUpperCase() === 'ACCEPT' ? 'ACCEPT' : 'DROP',
    outbound_policy: String(body?.outbound_policy || 'ACCEPT').toUpperCase() === 'DROP' ? 'DROP' : 'ACCEPT',
    inbound,
    outbound,
  };
}

export function parseFirewallLabel(value: unknown): string {
  const label = String(value || '').trim();
  if (label.length < 3 || label.length > 32) {
    throw new CustomerFirewallError('Firewall label must be 3–32 characters');
  }
  if (!FIREWALL_LABEL_PATTERN.test(label)) {
    throw new CustomerFirewallError(
      'Firewall label must start with a letter and use only letters, numbers, hyphens, or underscores (no consecutive -- or __)',
    );
  }
  return label;
}

function countAddresses(rule: FirewallRule): number {
  const ipv4 = rule.addresses?.ipv4?.length ?? 0;
  const ipv6 = rule.addresses?.ipv6?.length ?? 0;
  return ipv4 + ipv6;
}

export function assertRuleCountLimit(inbound: FirewallRule[], outbound: FirewallRule[]): void {
  const total = inbound.length + outbound.length;
  if (total > MAX_FIREWALL_RULES) {
    throw new CustomerFirewallError(`A firewall may have at most ${MAX_FIREWALL_RULES} rules`);
  }
  for (const rule of [...inbound, ...outbound]) {
    if (countAddresses(rule) > MAX_FIREWALL_ADDRESSES_PER_RULE) {
      throw new CustomerFirewallError(
        `Each rule may have at most ${MAX_FIREWALL_ADDRESSES_PER_RULE} addresses`,
      );
    }
  }
}

export function parseCreateFirewallBody(body: any): {
  label: string;
  rules: FirewallRuleset;
  devices: CreateFirewallDeviceInput[];
} {
  const label = parseFirewallLabel(body?.label);
  const rules = parseFirewallRuleset(body?.rules ?? body);
  const devices: CreateFirewallDeviceInput[] = [];
  if (Array.isArray(body?.devices)) {
    for (const row of body.devices) {
      const type = String(row?.type || '').toLowerCase();
      const id = String(row?.id || '').trim();
      if (!id) continue;
      if (type !== 'vps' && type !== 'platform') {
        throw new CustomerFirewallError('device type must be vps or platform');
      }
      devices.push({ type, id });
    }
  }
  return { label, rules, devices };
}

export function orgFirewallTag(organizationId: string): string {
  const slug = String(organizationId).replace(/-/g, '').slice(0, 24);
  return `skypanel-org-${slug}`;
}

export function firewallIdFromResponse(fw: unknown): number {
  const rec = fw && typeof fw === 'object' ? (fw as Record<string, unknown>) : {};
  const nested = rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : rec;
  return Number(nested.id);
}

function asRuleList(value: unknown): FirewallRule[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row) => row && typeof row === 'object') as FirewallRule[];
}

export function rulesetFromFirewall(fw: unknown): FirewallRuleset {
  const rec = fw && typeof fw === 'object' ? (fw as Record<string, unknown>) : {};
  const nested = rec.data && typeof rec.data === 'object' && !Array.isArray(rec.data)
    ? (rec.data as Record<string, unknown>)
    : rec;
  const rules = nested.rules && typeof nested.rules === 'object'
    ? (nested.rules as Record<string, unknown>)
    : nested;
  const inboundPolicy = String(rules.inbound_policy || 'DROP').toUpperCase() === 'ACCEPT' ? 'ACCEPT' : 'DROP';
  const outboundPolicy = String(rules.outbound_policy || 'ACCEPT').toUpperCase() === 'DROP' ? 'DROP' : 'ACCEPT';
  return {
    inbound_policy: inboundPolicy,
    outbound_policy: outboundPolicy,
    inbound: asRuleList(rules.inbound),
    outbound: asRuleList(rules.outbound),
  };
}

type LinodeFirewallRule = {
  protocol: string;
  ports?: string;
  addresses: { ipv4?: string[]; ipv6?: string[] };
  action: 'ACCEPT' | 'DROP';
  label?: string;
  description?: string;
};

function toLinodeRules(rules: FirewallRule[]): LinodeFirewallRule[] {
  return rules.map((rule) => ({
    protocol: String(rule.protocol || 'TCP').toUpperCase(),
    ports: rule.ports,
    addresses: rule.addresses && (rule.addresses.ipv4?.length || rule.addresses.ipv6?.length)
      ? rule.addresses
      : { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] },
    action: rule.action === 'DROP' ? 'DROP' : 'ACCEPT',
    label: rule.label,
    description: rule.description,
  }));
}

export async function listAttachedFirewalls(linodeId: number): Promise<Record<string, unknown>[]> {
  const data = await linodeService.getLinodeInstanceFirewalls(linodeId);
  const rows = Array.isArray((data as { data?: unknown[] })?.data)
    ? (data as { data: Record<string, unknown>[] }).data
    : Array.isArray(data)
      ? (data as Record<string, unknown>[])
      : [];
  return rows;
}

export async function assertFirewallAttachedToLinode(firewallId: number, linodeId: number): Promise<void> {
  const attached = await listAttachedFirewalls(linodeId);
  const match = attached.some((row) => Number(row.id) === firewallId);
  if (!match) {
    throw new CustomerFirewallError('Firewall is not attached to this server', 404);
  }
}

export async function createAndAttachFirewall(opts: {
  label: string;
  linodeId: number;
  tags: string[];
  rules?: FirewallRuleset;
}): Promise<{ id: number; firewall: Record<string, unknown> }> {
  const ruleset = opts.rules ?? {
    inbound_policy: 'DROP' as const,
    outbound_policy: 'ACCEPT' as const,
    inbound: DEFAULT_INBOUND_RULES,
    outbound: [],
  };
  const created = await linodeService.createFirewall(
    opts.label.slice(0, 32),
    {
      inbound_policy: ruleset.inbound_policy,
      outbound_policy: ruleset.outbound_policy,
      inbound: toLinodeRules(ruleset.inbound),
      outbound: toLinodeRules(ruleset.outbound),
    },
    opts.tags,
  );
  const id = firewallIdFromResponse(created);
  if (!Number.isInteger(id) || id <= 0) {
    throw new CustomerFirewallError('Firewall create returned no id', 502);
  }
  await linodeService.attachFirewallToLinode(id, opts.linodeId);
  const firewall = await linodeService.getFirewall(id);
  return { id, firewall: firewall as Record<string, unknown> };
}

export async function replaceFirewallRules(opts: {
  firewallId: number;
  linodeId: number;
  rules: FirewallRuleset;
  protectedInboundPorts?: number[];
}): Promise<Record<string, unknown>> {
  await assertFirewallAttachedToLinode(opts.firewallId, opts.linodeId);
  const inbound = Array.isArray(opts.rules.inbound) ? opts.rules.inbound : [];
  const outbound = Array.isArray(opts.rules.outbound) ? opts.rules.outbound : [];
  if (opts.protectedInboundPorts?.length) {
    assertProtectedInboundKept(inbound, opts.protectedInboundPorts);
  }
  await linodeService.updateFirewallRules(opts.firewallId, {
    inbound_policy: opts.rules.inbound_policy === 'ACCEPT' ? 'ACCEPT' : 'DROP',
    outbound_policy: opts.rules.outbound_policy === 'DROP' ? 'DROP' : 'ACCEPT',
    inbound: toLinodeRules(inbound),
    outbound: toLinodeRules(outbound),
  });
  return linodeService.getFirewall(opts.firewallId) as Promise<Record<string, unknown>>;
}

export async function addFirewallRule(opts: {
  firewallId: number;
  linodeId: number;
  direction: 'inbound' | 'outbound';
  rule: FirewallRule;
  protectedInboundPorts?: number[];
}): Promise<Record<string, unknown>> {
  await assertFirewallAttachedToLinode(opts.firewallId, opts.linodeId);
  const current = rulesetFromFirewall(await linodeService.getFirewall(opts.firewallId));
  const taken = [...current.inbound, ...current.outbound]
    .map((row) => row.label)
    .filter((label): label is string => Boolean(label));
  const rule: FirewallRule = {
    ...opts.rule,
    label: uniqueRuleLabel(opts.rule.label, taken),
  };
  const next: FirewallRuleset = {
    ...current,
    [opts.direction]: [...current[opts.direction], rule],
  };
  return replaceFirewallRules({
    firewallId: opts.firewallId,
    linodeId: opts.linodeId,
    rules: next,
    protectedInboundPorts: opts.protectedInboundPorts,
  });
}

export async function removeFirewallRule(opts: {
  firewallId: number;
  linodeId: number;
  direction: 'inbound' | 'outbound';
  index: number;
  protectedInboundPorts?: number[];
}): Promise<Record<string, unknown>> {
  await assertFirewallAttachedToLinode(opts.firewallId, opts.linodeId);
  const current = rulesetFromFirewall(await linodeService.getFirewall(opts.firewallId));
  const list = [...current[opts.direction]];
  if (opts.index < 0 || opts.index >= list.length) {
    throw new CustomerFirewallError('Rule index is out of range');
  }
  list.splice(opts.index, 1);
  const next: FirewallRuleset = { ...current, [opts.direction]: list };
  return replaceFirewallRules({
    firewallId: opts.firewallId,
    linodeId: opts.linodeId,
    rules: next,
    protectedInboundPorts: opts.protectedInboundPorts,
  });
}

// ── Org-scoped Cloud Firewall catalog ──

export async function registerOrgFirewall(
  organizationId: string,
  linodeFirewallId: number,
  createdBy?: string | null,
): Promise<void> {
  await query(
    `INSERT INTO organization_firewalls (organization_id, linode_firewall_id, created_by, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (organization_id, linode_firewall_id) DO UPDATE SET updated_at = NOW()`,
    [organizationId, linodeFirewallId, createdBy ?? null],
  );
}

export async function assertOrgOwnsFirewall(organizationId: string, firewallId: number): Promise<void> {
  const row = await query(
    `SELECT 1 FROM organization_firewalls
     WHERE organization_id = $1 AND linode_firewall_id = $2`,
    [organizationId, firewallId],
  );
  if (row.rows.length === 0) {
    throw new CustomerFirewallError('Firewall not found', 404);
  }
}

async function loadVpsByOrg(organizationId: string, vpsId: string) {
  const rowRes = await query(
    `SELECT id, label, provider_instance_id, configuration
     FROM vps_instances
     WHERE id = $1 AND organization_id = $2 AND status NOT IN ('deleted')`,
    [vpsId, organizationId],
  );
  if (rowRes.rows.length === 0) {
    throw new CustomerFirewallError('VPS instance not found', 404);
  }
  const row = rowRes.rows[0];
  if (isPlatformIncludedConfig(row.configuration)) {
    throw new CustomerFirewallError('VPS instance not found', 404);
  }
  return row;
}

async function loadPlatformByOrg(organizationId: string, serverId: string) {
  const rowRes = await query(
    `SELECT id, label, provider_instance_id, status
     FROM platform_servers
     WHERE id = $1 AND organization_id = $2 AND status <> 'destroyed'`,
    [serverId, organizationId],
  );
  if (rowRes.rows.length === 0) {
    throw new CustomerFirewallError('App Platform server not found', 404);
  }
  return rowRes.rows[0];
}

export async function resolveOrgDevice(
  organizationId: string,
  device: CreateFirewallDeviceInput,
): Promise<ResolvedOrgDevice> {
  if (device.type === 'vps') {
    const row = await loadVpsByOrg(organizationId, device.id);
    const linodeId = Number(row.provider_instance_id);
    if (!Number.isFinite(linodeId) || linodeId <= 0) {
      throw new CustomerFirewallError('VPS instance is still provisioning', 409);
    }
    return {
      type: 'vps',
      serverId: String(row.id),
      serverLabel: String(row.label || ''),
      linodeId,
      tag: config.VPS_TAG,
    };
  }
  const row = await loadPlatformByOrg(organizationId, device.id);
  if (String(row.status || '').toLowerCase() === 'provisioning') {
    throw new CustomerFirewallError('Server is still provisioning', 409);
  }
  const linodeId = Number(row.provider_instance_id);
  if (!Number.isInteger(linodeId) || linodeId <= 0) {
    throw new CustomerFirewallError('Server is still provisioning', 409);
  }
  return {
    type: 'platform',
    serverId: String(row.id),
    serverLabel: String(row.label || ''),
    linodeId,
    tag: config.APP_PLATFORM_TAG,
  };
}

export async function assertLinodeAvailableForAttach(linodeId: number, excludeFirewallId?: number): Promise<void> {
  const attached = await listAttachedFirewalls(linodeId);
  const blocking = attached.filter((row) => Number(row.id) !== excludeFirewallId);
  if (blocking.length > 0) {
    throw new CustomerFirewallError('This server already has a firewall attached', 409);
  }
}

async function syncPlatformFirewallId(serverId: string, firewallId: number | null): Promise<void> {
  await query(
    `UPDATE platform_servers SET firewall_id = $2, updated_at = NOW() WHERE id = $1`,
    [serverId, firewallId],
  );
}

async function buildServerMaps(organizationId: string): Promise<{
  vpsByLinode: Map<number, { id: string; label: string }>;
  platformByLinode: Map<number, { id: string; label: string }>;
}> {
  const vpsByLinode = new Map<number, { id: string; label: string }>();
  const platformByLinode = new Map<number, { id: string; label: string }>();

  const vpsRows = await query(
    `SELECT id, label, provider_instance_id, configuration
     FROM vps_instances
     WHERE organization_id = $1 AND status NOT IN ('deleted')`,
    [organizationId],
  );
  for (const row of vpsRows.rows) {
    if (isPlatformIncludedConfig(row.configuration)) continue;
    const linodeId = Number(row.provider_instance_id);
    if (Number.isFinite(linodeId) && linodeId > 0) {
      vpsByLinode.set(linodeId, { id: String(row.id), label: String(row.label || '') });
    }
  }

  const platformRows = await query(
    `SELECT id, label, provider_instance_id
     FROM platform_servers
     WHERE organization_id = $1 AND status <> 'destroyed'`,
    [organizationId],
  );
  for (const row of platformRows.rows) {
    const linodeId = Number(row.provider_instance_id);
    if (Number.isInteger(linodeId) && linodeId > 0) {
      platformByLinode.set(linodeId, { id: String(row.id), label: String(row.label || '') });
    }
  }

  return { vpsByLinode, platformByLinode };
}

function decorateDevices(
  rawDevices: Array<Record<string, unknown>>,
  vpsByLinode: Map<number, { id: string; label: string }>,
  platformByLinode: Map<number, { id: string; label: string }>,
): OrgFirewallDevice[] {
  const out: OrgFirewallDevice[] = [];
  for (const device of rawDevices) {
    const deviceId = Number(device.id);
    const entity = device.entity as { type?: string; id?: number } | undefined;
    if (!Number.isInteger(deviceId) || !entity || entity.type !== 'linode') continue;
    const linodeId = Number(entity.id);
    if (!Number.isInteger(linodeId) || linodeId <= 0) continue;
    const platform = platformByLinode.get(linodeId);
    if (platform) {
      out.push({
        deviceId,
        type: 'platform',
        serverId: platform.id,
        serverLabel: platform.label,
        linodeId,
      });
      continue;
    }
    const vps = vpsByLinode.get(linodeId);
    if (vps) {
      out.push({
        deviceId,
        type: 'vps',
        serverId: vps.id,
        serverLabel: vps.label,
        linodeId,
      });
    }
  }
  return out;
}

export async function syncOrgFirewallRegistry(organizationId: string): Promise<void> {
  const { vpsByLinode, platformByLinode } = await buildServerMaps(organizationId);

  const platformRows = await query(
    `SELECT firewall_id FROM platform_servers
     WHERE organization_id = $1 AND firewall_id IS NOT NULL AND status <> 'destroyed'`,
    [organizationId],
  );
  for (const row of platformRows.rows) {
    const fwId = Number(row.firewall_id);
    if (Number.isInteger(fwId) && fwId > 0) {
      await registerOrgFirewall(organizationId, fwId);
    }
  }

  for (const linodeId of new Set([...vpsByLinode.keys(), ...platformByLinode.keys()])) {
    try {
      const attached = await listAttachedFirewalls(linodeId);
      for (const fw of attached) {
        const fwId = Number(fw.id);
        if (Number.isInteger(fwId) && fwId > 0) {
          await registerOrgFirewall(organizationId, fwId);
        }
      }
    } catch {
      // Linode may be gone; skip
    }
  }
}

async function firewallToListItem(
  firewallId: number,
  vpsByLinode: Map<number, { id: string; label: string }>,
  platformByLinode: Map<number, { id: string; label: string }>,
): Promise<OrgFirewallListItem | null> {
  try {
    const fw = await linodeService.getFirewall(firewallId);
    const rec = fw as Record<string, unknown>;
    const devicesRaw = await linodeService.getFirewallDevices(firewallId);
    const devices = decorateDevices(
      devicesRaw as Array<Record<string, unknown>>,
      vpsByLinode,
      platformByLinode,
    );
    return {
      id: firewallId,
      label: String(rec.label || ''),
      status: String(rec.status || ''),
      rules: rulesetFromFirewall(fw),
      devices,
      unattached: devices.length === 0,
      created: rec.created ? String(rec.created) : undefined,
      updated: rec.updated ? String(rec.updated) : undefined,
    };
  } catch {
    return null;
  }
}

export async function listOrgFirewalls(organizationId: string): Promise<OrgFirewallListItem[]> {
  await syncOrgFirewallRegistry(organizationId);
  const rows = await query(
    `SELECT linode_firewall_id FROM organization_firewalls
     WHERE organization_id = $1
     ORDER BY created_at DESC`,
    [organizationId],
  );
  const { vpsByLinode, platformByLinode } = await buildServerMaps(organizationId);
  const out: OrgFirewallListItem[] = [];
  for (const row of rows.rows) {
    const item = await firewallToListItem(Number(row.linode_firewall_id), vpsByLinode, platformByLinode);
    if (item) out.push(item);
  }
  return out;
}

export async function getOrgFirewall(organizationId: string, firewallId: number): Promise<OrgFirewallListItem> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const { vpsByLinode, platformByLinode } = await buildServerMaps(organizationId);
  const item = await firewallToListItem(firewallId, vpsByLinode, platformByLinode);
  if (!item) {
    throw new CustomerFirewallError('Firewall not found', 404);
  }
  return item;
}

export async function createCustomerFirewall(opts: {
  organizationId: string;
  userId?: string | null;
  label: string;
  rules: FirewallRuleset;
  devices?: CreateFirewallDeviceInput[];
}): Promise<OrgFirewallListItem> {
  const resolved: ResolvedOrgDevice[] = [];
  const seenLinode = new Set<number>();
  for (const device of opts.devices ?? []) {
    const row = await resolveOrgDevice(opts.organizationId, device);
    if (seenLinode.has(row.linodeId)) {
      throw new CustomerFirewallError('Duplicate server in devices list', 400);
    }
    seenLinode.add(row.linodeId);
    await assertLinodeAvailableForAttach(row.linodeId);
    resolved.push(row);
  }

  const tags = [orgFirewallTag(opts.organizationId)];
  const productTags = new Set(resolved.map((row) => row.tag));
  for (const tag of productTags) tags.push(tag);

  const linodeIds = resolved.map((row) => row.linodeId);
  const created = await linodeService.createFirewall(
    opts.label.slice(0, 32),
    {
      inbound_policy: opts.rules.inbound_policy,
      outbound_policy: opts.rules.outbound_policy,
      inbound: toLinodeRules(opts.rules.inbound),
      outbound: toLinodeRules(opts.rules.outbound),
    },
    tags,
    linodeIds.length ? { linodes: linodeIds } : undefined,
  );
  const firewallId = firewallIdFromResponse(created);
  if (!Number.isInteger(firewallId) || firewallId <= 0) {
    throw new CustomerFirewallError('Firewall create returned no id', 502);
  }

  await registerOrgFirewall(opts.organizationId, firewallId, opts.userId ?? null);

  for (const row of resolved) {
    if (row.type === 'platform') {
      await syncPlatformFirewallId(row.serverId, firewallId);
    }
  }

  return getOrgFirewall(opts.organizationId, firewallId);
}

export async function updateOrgFirewall(
  organizationId: string,
  firewallId: number,
  updates: { label?: string; status?: 'enabled' | 'disabled' },
): Promise<OrgFirewallListItem> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const payload: { label?: string; status?: 'enabled' | 'disabled' } = {};
  if (updates.label !== undefined) payload.label = parseFirewallLabel(updates.label);
  if (updates.status !== undefined) payload.status = updates.status;
  if (Object.keys(payload).length === 0) {
    throw new CustomerFirewallError('No updates provided', 400);
  }
  await linodeService.updateFirewall(firewallId, payload);
  await query(
    `UPDATE organization_firewalls SET updated_at = NOW()
     WHERE organization_id = $1 AND linode_firewall_id = $2`,
    [organizationId, firewallId],
  );
  return getOrgFirewall(organizationId, firewallId);
}

export async function deleteOrgFirewall(organizationId: string, firewallId: number): Promise<void> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const item = await getOrgFirewall(organizationId, firewallId);
  for (const device of item.devices) {
    if (device.type === 'platform') {
      await syncPlatformFirewallId(device.serverId, null);
    }
  }
  await linodeService.deleteFirewall(firewallId);
  await query(
    `DELETE FROM organization_firewalls
     WHERE organization_id = $1 AND linode_firewall_id = $2`,
    [organizationId, firewallId],
  );
}

export async function replaceOrgFirewallRules(
  organizationId: string,
  firewallId: number,
  rules: FirewallRuleset,
  protectedInboundPorts?: number[],
): Promise<Record<string, unknown>> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const inbound = Array.isArray(rules.inbound) ? rules.inbound : [];
  const outbound = Array.isArray(rules.outbound) ? rules.outbound : [];
  if (protectedInboundPorts?.length) {
    assertProtectedInboundKept(inbound, protectedInboundPorts);
  }
  await linodeService.updateFirewallRules(firewallId, {
    inbound_policy: rules.inbound_policy === 'ACCEPT' ? 'ACCEPT' : 'DROP',
    outbound_policy: rules.outbound_policy === 'DROP' ? 'DROP' : 'ACCEPT',
    inbound: toLinodeRules(inbound),
    outbound: toLinodeRules(outbound),
  });
  return linodeService.getFirewall(firewallId) as Promise<Record<string, unknown>>;
}

export async function addOrgFirewallRule(
  organizationId: string,
  firewallId: number,
  direction: 'inbound' | 'outbound',
  rule: FirewallRule,
  protectedInboundPorts?: number[],
): Promise<Record<string, unknown>> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const current = rulesetFromFirewall(await linodeService.getFirewall(firewallId));
  const taken = [...current.inbound, ...current.outbound]
    .map((row) => row.label)
    .filter((label): label is string => Boolean(label));
  const nextRule: FirewallRule = {
    ...rule,
    label: uniqueRuleLabel(rule.label, taken),
  };
  const next: FirewallRuleset = {
    ...current,
    [direction]: [...current[direction], nextRule],
  };
  return replaceOrgFirewallRules(organizationId, firewallId, next, protectedInboundPorts);
}

export async function removeOrgFirewallRule(
  organizationId: string,
  firewallId: number,
  direction: 'inbound' | 'outbound',
  index: number,
  protectedInboundPorts?: number[],
): Promise<Record<string, unknown>> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const current = rulesetFromFirewall(await linodeService.getFirewall(firewallId));
  const list = [...current[direction]];
  if (index < 0 || index >= list.length) {
    throw new CustomerFirewallError('Rule index is out of range');
  }
  list.splice(index, 1);
  const next: FirewallRuleset = { ...current, [direction]: list };
  return replaceOrgFirewallRules(organizationId, firewallId, next, protectedInboundPorts);
}

export async function attachOrgFirewallDevice(
  organizationId: string,
  firewallId: number,
  device: CreateFirewallDeviceInput,
): Promise<OrgFirewallListItem> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const resolved = await resolveOrgDevice(organizationId, device);
  await assertLinodeAvailableForAttach(resolved.linodeId, firewallId);
  await linodeService.attachFirewallToLinode(firewallId, resolved.linodeId);
  if (resolved.type === 'platform') {
    await syncPlatformFirewallId(resolved.serverId, firewallId);
  }
  return getOrgFirewall(organizationId, firewallId);
}

export async function detachOrgFirewallDevice(
  organizationId: string,
  firewallId: number,
  deviceId: number,
): Promise<OrgFirewallListItem> {
  await assertOrgOwnsFirewall(organizationId, firewallId);
  const item = await getOrgFirewall(organizationId, firewallId);
  const match = item.devices.find((row) => row.deviceId === deviceId);
  if (!match) {
    throw new CustomerFirewallError('Device not found on this firewall', 404);
  }
  await linodeService.detachFirewallFromLinode(firewallId, deviceId);
  if (match.type === 'platform') {
    await syncPlatformFirewallId(match.serverId, null);
  }
  return getOrgFirewall(organizationId, firewallId);
}

export async function listOrgFirewallDevices(
  organizationId: string,
  firewallId: number,
): Promise<OrgFirewallDevice[]> {
  const item = await getOrgFirewall(organizationId, firewallId);
  return item.devices;
}
