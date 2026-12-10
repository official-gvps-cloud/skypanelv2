/**
 * Networking query layer
 *
 * Centralizes the TanStack Query keys + staleTimes for the admin networking
 * section. Previously every networking component declared its own ad-hoc
 * `queryKey: ["admin","networking",...]` literal with the default
 * `staleTime: 0`, which forced a refetch on every mount — and because Radix
 * unmounts inactive TabsContent, that produced the "flash previous tab" bug.
 *
 * Two things fix that:
 *  1. `AdminNetworkingSection` now keeps all panels mounted (forceMount +
 *     hidden), so hooks never tear down between tab clicks.
 *  2. These hooks set a real `staleTime` so even a genuine remount serves
 *     cached data instantly and refetches in the background (no empty/loading
 *     flash).
 *
 * Keys follow the existing `categoryMappingKeys` factory pattern in
 * `useCategoryMappings.ts`. Service calls delegate to `ipamService`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listIPs,
  listIPv6Pools,
  listVLANs,
  deleteIPAddress,
  deleteVLAN,
  updateReverseDNS,
  listFirewalls,
  getFirewallRules,
  getFirewallDevices,
  getFirewallSettings,
  listFirewallTemplates,
  updateFirewall,
  updateFirewallRules,
  deleteFirewall,
  attachFirewallDevice,
  detachFirewallDevice,
  getNetworkingRdnsConfig,
  updateNetworkingRdnsConfig,
  type IPAMIPAddress,
  type IPAMIPv6Pool,
  type IPAMVLAN,
  type IPAMFirewall,
  type IPAMFirewallRule,
  type IPAMFirewallDevice,
  type IPAMFirewallSettings,
  type IPAMFirewallTemplate,
  type IPAMFirewallRules,
  type NetworkingRdnsConfig,
} from "@/services/ipamService";

// ── Stale times ────────────────────────────────────────────────────────────
// Lists change when admins act, so a short window is plenty. Config (rdns,
// firewall-settings, templates) is near-static.
const LIST_STALE_MS = 60 * 1000; // 1 minute
const CONFIG_STALE_MS = 5 * 60 * 1000; // 5 minutes

// ── Envelope unwrapping ────────────────────────────────────────────────────
// ipamService functions return ApiResult<T> = { success, data?, error? }.
// TanStack expects queryFn to return raw T (and throw on failure), so unwrap
// here. The rDNS config functions already return raw values (no envelope).
async function unwrap<T>(promise: Promise<{ success: boolean; data?: T; error?: string }>): Promise<T> {
  const result = await promise;
  if (!result.success || result.data === undefined) {
    throw new Error(result.error || "Network request failed");
  }
  return result.data;
}

// ── Query key factory ──────────────────────────────────────────────────────
// Firewall ids are numeric upstream, but keys are strings for stable hashing.
export const networkingKeys = {
  all: ["admin", "networking"] as const,
  ips: (page: number) => ["admin", "networking", "ips", page] as const,
  ipv6Pools: ["admin", "networking", "ipv6-pools"] as const,
  vlans: ["admin", "networking", "vlans"] as const,
  rdns: ["admin", "networking", "rdns"] as const,
  firewalls: ["admin", "networking", "firewalls"] as const,
  firewall: (id: number | string) =>
    ["admin", "networking", "firewalls", String(id)] as const,
  firewallRules: (id: number | string) =>
    ["admin", "networking", "firewalls", String(id), "rules"] as const,
  firewallDevices: (id: number | string) =>
    ["admin", "networking", "firewalls", String(id), "devices"] as const,
  firewallSettings: ["admin", "networking", "firewall-settings"] as const,
  firewallTemplates: ["admin", "networking", "firewall-templates"] as const,
};

// ── IP Addresses ───────────────────────────────────────────────────────────

export function useIPs(page: number) {
  return useQuery({
    queryKey: networkingKeys.ips(page),
    queryFn: () => unwrap(listIPs(page)),
    staleTime: LIST_STALE_MS,
  });
}

export function useIPv6Pools() {
  return useQuery<IPAMIPv6Pool[]>({
    queryKey: networkingKeys.ipv6Pools,
    queryFn: () => unwrap(listIPv6Pools()),
    staleTime: LIST_STALE_MS,
  });
}

export function useDeleteIPAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { instanceId: string; address: string }) =>
      deleteIPAddress(vars.instanceId, vars.address),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "networking", "ips"] });
    },
  });
}

export function useUpdateReverseDNS() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { address: string; rdns: string | null }) =>
      updateReverseDNS(vars.address, vars.rdns),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "networking", "ips"] });
    },
  });
}

// ── VLANs ──────────────────────────────────────────────────────────────────

export function useVLANs() {
  return useQuery<IPAMVLAN[]>({
    queryKey: networkingKeys.vlans,
    queryFn: () => unwrap(listVLANs()),
    staleTime: LIST_STALE_MS,
  });
}

export function useDeleteVLAN() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { regionId: string; label: string }) =>
      deleteVLAN(vars.regionId, vars.label),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: networkingKeys.vlans });
    },
  });
}

// ── Firewalls ──────────────────────────────────────────────────────────────

export function useFirewalls() {
  return useQuery<IPAMFirewall[]>({
    queryKey: networkingKeys.firewalls,
    queryFn: () => unwrap(listFirewalls()),
    staleTime: LIST_STALE_MS,
  });
}

export function useFirewallRules(firewallId: number | null | undefined) {
  return useQuery<IPAMFirewallRules>({
    queryKey: networkingKeys.firewallRules(firewallId ?? 0),
    queryFn: () => unwrap(getFirewallRules(firewallId as number)),
    enabled: typeof firewallId === "number",
    staleTime: LIST_STALE_MS,
  });
}

export function useFirewallDevices(firewallId: number | null | undefined) {
  return useQuery<IPAMFirewallDevice[]>({
    queryKey: networkingKeys.firewallDevices(firewallId ?? 0),
    queryFn: () => unwrap(getFirewallDevices(firewallId as number)),
    enabled: typeof firewallId === "number",
    staleTime: LIST_STALE_MS,
  });
}

export function useFirewallSettings() {
  return useQuery<IPAMFirewallSettings>({
    queryKey: networkingKeys.firewallSettings,
    queryFn: () => unwrap(getFirewallSettings()),
    staleTime: CONFIG_STALE_MS,
  });
}

export function useFirewallTemplates() {
  return useQuery<IPAMFirewallTemplate[]>({
    queryKey: networkingKeys.firewallTemplates,
    queryFn: () => unwrap(listFirewallTemplates()),
    staleTime: CONFIG_STALE_MS,
  });
}

export function useUpdateFirewall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      id: number;
      data: { label?: string; status?: IPAMFirewall["status"]; tags?: string[] };
    }) => updateFirewall(vars.id, vars.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: networkingKeys.firewalls });
    },
  });
}

export function useUpdateFirewallRules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: number; rules: IPAMFirewallRules }) =>
      updateFirewallRules(vars.id, vars.rules),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({
        queryKey: networkingKeys.firewallRules(vars.id),
      });
    },
  });
}

export function useDeleteFirewall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteFirewall(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: networkingKeys.firewalls });
    },
  });
}

export function useAttachFirewallDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { firewallId: number; type: string; entityId: number }) =>
      attachFirewallDevice(vars.firewallId, vars.type, vars.entityId),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({
        queryKey: networkingKeys.firewallDevices(vars.firewallId),
      });
    },
  });
}

export function useDetachFirewallDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { firewallId: number; deviceId: number }) =>
      detachFirewallDevice(vars.firewallId, vars.deviceId),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({
        queryKey: networkingKeys.firewallDevices(vars.firewallId),
      });
    },
  });
}

// ── rDNS config ────────────────────────────────────────────────────────────

export function useNetworkingRdnsConfig() {
  return useQuery<NetworkingRdnsConfig>({
    queryKey: networkingKeys.rdns,
    queryFn: () => getNetworkingRdnsConfig(),
    staleTime: CONFIG_STALE_MS,
  });
}

export function useUpdateNetworkingRdnsConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rdnsBaseDomain: string) =>
      updateNetworkingRdnsConfig(rdnsBaseDomain),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: networkingKeys.rdns });
    },
  });
}

export type {
  IPAMIPAddress,
  IPAMIPv6Pool,
  IPAMVLAN,
  IPAMFirewall,
  IPAMFirewallRule,
  IPAMFirewallDevice,
  IPAMFirewallSettings,
  IPAMFirewallTemplate,
  IPAMFirewallRules,
  NetworkingRdnsConfig,
};
