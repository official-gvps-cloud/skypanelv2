/**
 * VPS-related React Query hooks.
 *
 * Provides hooks for fetching VPS firewall data and managing query keys
 * for cache invalidation.
 *
 * @module src/hooks/useVps
 */

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";

/** A single firewall rule (inbound or outbound). */
export type VpsFirewallRule = {
  protocol?: string;
  ports?: string;
  action?: string;
  label?: string;
  addresses?: { ipv4?: string[]; ipv6?: string[] };
};

/** Complete firewall ruleset with inbound/outbound policies and rules. */
export type VpsFirewallRuleset = {
  inbound_policy?: string;
  outbound_policy?: string;
  inbound?: VpsFirewallRule[];
  outbound?: VpsFirewallRule[];
};

/** Aggregated firewall data combining Linode firewall with VPS instance metadata. */
export type AggregatedVpsFirewall = {
  id: number;
  label: string;
  status: string;
  linodeId: number;
  vpsInstanceId: string;
  vpsLabel: string;
  rules: VpsFirewallRuleset;
  platform_server_id?: string | null;
  platform_server_label?: string | null;
  target_kind?: "vps" | "platform";
  protectedInboundPorts?: number[];
};

/** Response wrapper for firewall list endpoint. */
export type VpsFirewallsResponse = {
  firewalls: AggregatedVpsFirewall[];
};

/** Query key factory for VPS-related queries. */
export const vpsKeys = {
  all: ["vps"] as const,
  firewalls: () => ["vps-firewalls"] as const,
};

/**
 * Hook to fetch all VPS firewalls for the current organization.
 *
 * @param enabled - Whether the query should execute (default: true)
 * @returns React Query result with firewall data
 */
export function useVpsFirewalls(enabled = true) {
  return useQuery<VpsFirewallsResponse>({
    queryKey: vpsKeys.firewalls(),
    queryFn: async () => await apiClient.get<VpsFirewallsResponse>("/vps/firewalls"),
    enabled,
  });
}
