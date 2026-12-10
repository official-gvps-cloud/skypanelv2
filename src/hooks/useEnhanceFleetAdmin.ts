import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";

// ---------------------------------------------------------------------------
// Server / node fleet
// ---------------------------------------------------------------------------

export const enhanceFleetKeys = {
  all: ["enhance-fleet"] as const,
  servers: (options?: { offset?: number; limit?: number }) => ["enhance-fleet", "servers", options ?? {}] as const,
  server: (id: string) => ["enhance-fleet", "server", id] as const,
  status: (id: string) => ["enhance-fleet", "server", id, "status"] as const,
  roles: (id: string) => ["enhance-fleet", "server", id, "roles"] as const,
  webserver: (id: string) => ["enhance-fleet", "server", id, "webserver"] as const,
  modsecStatus: (id: string) => ["enhance-fleet", "server", id, "modsec-status"] as const,
  modsecConf: (id: string) => ["enhance-fleet", "server", id, "modsec-conf"] as const,
  owasp: (id: string) => ["enhance-fleet", "server", id, "owasp"] as const,
  spamWhitelist: (id: string) => ["enhance-fleet", "server", id, "spam-whitelist"] as const,
  smtpRateLimit: (id: string) => ["enhance-fleet", "server", id, "smtp-rate-limit"] as const,
  websiteRateLimit: (id: string) => ["enhance-fleet", "server", id, "website-rate-limit"] as const,
  packages: (id: string) => ["enhance-fleet", "server", id, "packages"] as const,
  historicStats: (id: string) => ["enhance-fleet", "server", id, "historic-stats"] as const,
  liveStats: (id: string) => ["enhance-fleet", "server", id, "live-stats"] as const,
  registrationKey: () => ["enhance-fleet", "registration-key"] as const,
  installCmd: () => ["enhance-fleet", "install-cmd"] as const,
  loginPolicy: () => ["enhance-fleet", "login-policy"] as const,
  reports: () => ["enhance-fleet", "reports"] as const,
  groups: () => ["enhance-fleet", "groups"] as const,
  dnsPool: () => ["enhance-fleet", "dns-pool"] as const,
};

/** List API: string (`enabled`|`disabled`|`notInstalled`); detail API: `{ state }`. */
export type EnhanceRoleValue = string | { state?: string; status?: string };

export interface EnhanceServerSummary {
  id: string;
  friendlyName: string;
  hostname: string;
  groupId?: string | null;
  isControlPanel?: boolean;
  isConfigured?: boolean;
  isDecommissioned?: boolean;
  roles?: Record<string, EnhanceRoleValue>;
  ips?: Array<{ ip: string; isPrimary: boolean }>;
  createdAt?: string;
  updateRequired?: boolean;
}

/**
 * Normalize Enhance role values for safe React rendering.
 * List endpoints return strings; server detail returns `{ state, status? }`.
 */
export function enhanceRoleState(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "state" in value) {
    const s = (value as { state: unknown }).state;
    return typeof s === "string" ? s : null;
  }
  return null;
}

/** True when the role is present and not `notInstalled`. */
export function enhanceRoleInstalled(value: unknown): boolean {
  const state = enhanceRoleState(value);
  return state != null && state !== "notInstalled";
}

export function useEnhanceServers(options?: { offset?: number; limit?: number }) {
  return useQuery({
    queryKey: enhanceFleetKeys.servers(options),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (options?.offset) params.set("offset", String(options.offset));
      if (options?.limit) params.set("limit", String(options.limit));
      const suffix = params.toString() ? `?${params}` : "";
      return apiClient.get<{ items: EnhanceServerSummary[]; total: number }>(`/admin/enhance/servers${suffix}`);
    },
  });
}

export function useEnhanceServer(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.server(serverId ?? ""),
    queryFn: async () => apiClient.get<any>(`/admin/enhance/servers/${serverId}`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerRoles(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.roles(serverId ?? ""),
    queryFn: async () => apiClient.get<any>(`/admin/enhance/servers/${serverId}/roles`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerWebserverKind(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.webserver(serverId ?? ""),
    queryFn: async () => apiClient.get<{ webserverKind: string }>(`/admin/enhance/servers/${serverId}/webserver`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerModSecStatus(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.modsecStatus(serverId ?? ""),
    queryFn: async () => apiClient.get<{ enabled: boolean }>(`/admin/enhance/servers/${serverId}/modsec-status`),
    enabled: !!serverId,
  });
}

/** GET modsec-conf may return a bare string or `{ conf: string }` — normalize to string. */
export function useEnhanceServerModSecConf(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.modsecConf(serverId ?? ""),
    queryFn: async () => {
      const raw = await apiClient.get<string | { conf?: string }>(`/admin/enhance/servers/${serverId}/modsec-conf`);
      if (typeof raw === "string") return raw;
      if (raw && typeof raw === "object" && typeof raw.conf === "string") return raw.conf;
      return "";
    },
    enabled: !!serverId,
  });
}

export function useEnhanceServerOwasp(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.owasp(serverId ?? ""),
    queryFn: async () => apiClient.get<{ current: string; available: string }>(`/admin/enhance/servers/${serverId}/owasp`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerSpamWhitelist(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.spamWhitelist(serverId ?? ""),
    queryFn: async () => apiClient.get<string[]>(`/admin/enhance/servers/${serverId}/spam/ip-whitelist`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerSmtpRateLimit(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.smtpRateLimit(serverId ?? ""),
    queryFn: async () => apiClient.get<number>(`/admin/enhance/servers/${serverId}/spam/smtp-rate-limit`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerWebsiteRateLimit(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.websiteRateLimit(serverId ?? ""),
    queryFn: async () => apiClient.get<number | null>(`/admin/enhance/servers/${serverId}/spam/website-rate-limit`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerPackages(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.packages(serverId ?? ""),
    queryFn: async () => apiClient.get<any>(`/admin/enhance/servers/${serverId}/packages`),
    enabled: !!serverId,
  });
}

export interface EnhanceServerStatEntry {
  serverId: string;
  ioWait: number;
  ramUsage: number;
  swapUsage: number;
  systemLoad: number;
  uptime: number;
  recordedAt: string;
}

export interface EnhanceSpaceUsage {
  total: number;
  used: number;
}

export interface EnhanceDiskInfo {
  name: string;
  mountPoint: string;
  fileSystem: string;
  usage: EnhanceSpaceUsage;
  kind?: string;
}

export interface EnhanceServerLiveStats {
  uptime: { uptime: number } | null;
  load: { load: number } | null;
  iowait: { ioWait: number } | null;
  disk: { disks?: EnhanceDiskInfo[] } | null;
  memory: {
    ram?: EnhanceSpaceUsage;
    swap?: EnhanceSpaceUsage;
  } | null;
  network: { latency: number; packetLoss: number } | null;
}

export function useEnhanceServerHistoricStats(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.historicStats(serverId ?? ""),
    queryFn: async () =>
      apiClient.get<{ items: EnhanceServerStatEntry[] }>(`/admin/enhance/servers/${serverId}/historic-stats`),
    enabled: !!serverId,
  });
}

export function useEnhanceServerLiveStats(serverId: string | null) {
  return useQuery({
    queryKey: enhanceFleetKeys.liveStats(serverId ?? ""),
    queryFn: async () => apiClient.get<EnhanceServerLiveStats>(`/admin/enhance/servers/${serverId}/live-stats`),
    enabled: !!serverId,
  });
}

export function useEnhanceRegistrationKey(enabled: boolean) {
  return useQuery({
    queryKey: enhanceFleetKeys.registrationKey(),
    queryFn: async () => apiClient.get<string>(`/admin/enhance/servers/registration-key`),
    enabled,
  });
}

export function useEnhanceInstallCmd(enabled: boolean) {
  return useQuery({
    queryKey: enhanceFleetKeys.installCmd(),
    queryFn: async () => apiClient.get<{ cmd: string }>(`/admin/enhance/servers/install-cmd`),
    enabled,
  });
}

// ---------------------------------------------------------------------------
// Server groups + DNS pool (fleet-level)
// ---------------------------------------------------------------------------

export interface EnhanceServerGroup {
  id: string;
  name: string;
  serverCount?: number;
  createdAt?: string;
  [key: string]: unknown;
}

/** Normalize groups payload: array | { items } | { groups } | { regions }. */
function normalizeGroups(raw: unknown): EnhanceServerGroup[] {
  if (Array.isArray(raw)) return raw as EnhanceServerGroup[];
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const key of ["items", "groups", "regions"]) {
      if (Array.isArray(obj[key])) return obj[key] as EnhanceServerGroup[];
    }
  }
  return [];
}

export interface EnhanceDnsPool {
  ips: string[];
  nameservers: string[];
}

const emptyDnsPool: EnhanceDnsPool = { ips: [], nameservers: [] };

/**
 * Normalize DNS pool payload: { ips, nameservers } (current shape) with
 * legacy fallbacks — string[] | { items } | { dnsPool } | { dns_pool }.
 */
function normalizeDnsPool(raw: unknown): EnhanceDnsPool {
  const toIpList = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.map((entry) => (typeof entry === "string" ? entry : String((entry as any)?.ip ?? entry)))
      : [];

  if (Array.isArray(raw)) {
    return { ips: toIpList(raw), nameservers: [] };
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const nameservers = toIpList(obj.nameservers ?? obj.nameServers);
    if (Array.isArray(obj.ips)) {
      return { ips: toIpList(obj.ips), nameservers };
    }
    for (const key of ["items", "dnsPool", "dns_pool"]) {
      if (Array.isArray(obj[key])) {
        return { ips: toIpList(obj[key]), nameservers };
      }
    }
  }
  return emptyDnsPool;
}

export function useEnhanceServerGroups() {
  return useQuery({
    queryKey: enhanceFleetKeys.groups(),
    queryFn: async () => {
      const raw = await apiClient.get<unknown>(`/admin/enhance/servers/groups`);
      return normalizeGroups(raw);
    },
  });
}

export function useEnhanceDnsPool() {
  return useQuery({
    queryKey: enhanceFleetKeys.dnsPool(),
    queryFn: async () => {
      const raw = await apiClient.get<unknown>(`/admin/enhance/servers/dns-pool`);
      return normalizeDnsPool(raw);
    },
  });
}

// ---------------------------------------------------------------------------
// Login policy / lockdown / reports
// ---------------------------------------------------------------------------

export function useEnhanceLoginPolicySettings() {
  return useQuery({
    queryKey: enhanceFleetKeys.loginPolicy(),
    queryFn: async () => apiClient.get<any>(`/admin/enhance/login-policy/settings`),
  });
}

export function useEnhanceBlockedIpsReport() {
  return useQuery({
    queryKey: [...enhanceFleetKeys.reports(), "blocked-ips"],
    queryFn: async () =>
      apiClient.get<Record<string, { blockedUntil?: number | string; currentFailures?: number; allFailures?: number }>>(
        `/admin/enhance/reports/blocked-ips`,
      ),
  });
}

export function useEnhanceBlockedLoginsReport() {
  return useQuery({
    queryKey: [...enhanceFleetKeys.reports(), "blocked-logins"],
    queryFn: async () =>
      apiClient.get<Record<string, { blockedUntil?: number | string; currentFailures?: number; allFailures?: number }>>(
        `/admin/enhance/reports/blocked-logins`,
      ),
  });
}
