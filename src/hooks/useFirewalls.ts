import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";

export type FirewallRule = {
  protocol?: string;
  ports?: string;
  action?: string;
  label?: string;
  description?: string;
  addresses?: { ipv4?: string[]; ipv6?: string[] };
};

export type FirewallRuleset = {
  inbound_policy?: "ACCEPT" | "DROP";
  outbound_policy?: "ACCEPT" | "DROP";
  inbound?: FirewallRule[];
  outbound?: FirewallRule[];
};

export type OrgFirewallDevice = {
  deviceId: number;
  type: "vps" | "platform";
  serverId: string;
  serverLabel: string;
  linodeId: number;
};

export type OrgFirewall = {
  id: number;
  label: string;
  status: string;
  rules: FirewallRuleset;
  devices: OrgFirewallDevice[];
  unattached: boolean;
  created?: string;
  updated?: string;
};

export type CreateFirewallPayload = {
  label: string;
  rules: {
    inbound_policy: "ACCEPT" | "DROP";
    outbound_policy: "ACCEPT" | "DROP";
    inbound?: FirewallRule[];
    outbound?: FirewallRule[];
  };
  devices?: Array<{ type: "vps" | "platform"; id: string }>;
};

export type FirewallTarget = {
  id: string;
  label: string;
  status: string;
  kind: "vps" | "platform";
  platformServerId?: string;
  protected: boolean;
};

export const firewallKeys = {
  all: ["firewalls"] as const,
  list: () => ["firewalls", "list"] as const,
  detail: (id: number) => ["firewalls", "detail", id] as const,
  targets: () => ["firewalls", "targets"] as const,
};

export function useOrgFirewalls(enabled = true) {
  return useQuery<{ firewalls: OrgFirewall[] }>({
    queryKey: firewallKeys.list(),
    queryFn: async () => await apiClient.get<{ firewalls: OrgFirewall[] }>("/firewalls"),
    enabled,
  });
}

export function useOrgFirewall(firewallId: number, enabled = true) {
  return useQuery<{ firewall: OrgFirewall }>({
    queryKey: firewallKeys.detail(firewallId),
    queryFn: async () => await apiClient.get<{ firewall: OrgFirewall }>(`/firewalls/${firewallId}`),
    enabled: enabled && Number.isInteger(firewallId) && firewallId > 0,
  });
}

export function useFirewallTargets(vpsEnabled: boolean, platformEnabled: boolean) {
  return useQuery<FirewallTarget[]>({
    queryKey: firewallKeys.targets(),
    queryFn: async () => {
      const [vpsRes, platformRes, fwRes] = await Promise.all([
        vpsEnabled ? apiClient.get<{ instances: Array<{ id: string; label: string; status: string }> }>("/vps") : Promise.resolve({ instances: [] }),
        platformEnabled
          ? apiClient.get<{ servers: Array<{ id: string; label: string; status: string }> }>("/platform/servers")
          : Promise.resolve({ servers: [] }),
        apiClient.get<{ firewalls: OrgFirewall[] }>("/firewalls"),
      ]);

      const protectedLinode = new Set<number>();
      for (const fw of fwRes.firewalls ?? []) {
        for (const device of fw.devices ?? []) {
          protectedLinode.add(device.linodeId);
        }
      }

      const protectedServerIds = new Set<string>();
      for (const fw of fwRes.firewalls ?? []) {
        for (const device of fw.devices ?? []) {
          protectedServerIds.add(`${device.type}:${device.serverId}`);
        }
      }

      const targets: FirewallTarget[] = [];
      for (const row of vpsRes.instances ?? []) {
        targets.push({
          id: String(row.id),
          label: row.label,
          status: row.status,
          kind: "vps",
          protected: protectedServerIds.has(`vps:${row.id}`),
        });
      }
      for (const row of platformRes.servers ?? []) {
        if (row.status === "destroyed" || row.status === "provisioning") continue;
        targets.push({
          id: `platform:${row.id}`,
          label: row.label,
          status: row.status,
          kind: "platform",
          platformServerId: row.id,
          protected: protectedServerIds.has(`platform:${row.id}`),
        });
      }
      void protectedLinode;
      return targets;
    },
    enabled: vpsEnabled || platformEnabled,
  });
}

export function useCreateFirewall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateFirewallPayload) =>
      await apiClient.post<{ firewall: OrgFirewall }>("/firewalls", payload),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useUpdateFirewall(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { label?: string; status?: "enabled" | "disabled" }) =>
      await apiClient.put<{ firewall: OrgFirewall }>(`/firewalls/${firewallId}`, body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useDeleteFirewall(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => await apiClient.delete<{ success: boolean }>(`/firewalls/${firewallId}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useAttachFirewallDevice(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (device: { type: "vps" | "platform"; id: string }) =>
      await apiClient.post<{ firewall: OrgFirewall }>(`/firewalls/${firewallId}/devices`, device),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useDetachFirewallDevice(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (deviceId: number) =>
      await apiClient.delete<{ firewall: OrgFirewall }>(`/firewalls/${firewallId}/devices/${deviceId}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useReplaceFirewallRules(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rules: FirewallRuleset) =>
      await apiClient.put<{ firewall: OrgFirewall & { rules: FirewallRuleset } }>(
        `/firewalls/${firewallId}/rules`,
        rules,
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useAddFirewallRule(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) =>
      await apiClient.post(`/firewalls/${firewallId}/rules`, body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}

export function useRemoveFirewallRule(firewallId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ direction, index }: { direction: "inbound" | "outbound"; index: number }) =>
      await apiClient.delete(`/firewalls/${firewallId}/rules/${index}?direction=${direction}`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: firewallKeys.all });
    },
  });
}
