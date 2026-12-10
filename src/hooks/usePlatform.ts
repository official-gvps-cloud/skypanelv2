import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { isPlatformTransitioning } from "@/lib/platformTabs";

export const platformKeys = {
  all: ["platform"] as const,
  status: () => ["platform", "status"] as const,
  plans: () => ["platform", "plans"] as const,
  regions: (planId?: string) => ["platform", "regions", planId || ""] as const,
  servers: () => ["platform", "servers"] as const,
  server: (id: string) => ["platform", "servers", id] as const,
  apps: (serverId: string) => ["platform", "servers", serverId, "apps"] as const,
  app: (id: string) => ["platform", "apps", id] as const,
  deployments: (appId: string) => ["platform", "apps", appId, "deployments"] as const,
  deployment: (id: string) => ["platform", "deployments", id] as const,
  domains: (appId: string) => ["platform", "apps", appId, "domains"] as const,
  logs: (appId: string, jobId?: string) => ["platform", "apps", appId, "logs", jobId || ""] as const,
  env: (appId: string) => ["platform", "apps", appId, "env"] as const,
  store: () => ["platform", "store"] as const,
  storeTemplate: (id: string) => ["platform", "store", id] as const,
  github: () => ["platform", "github"] as const,
  githubRepos: () => ["platform", "github", "repos"] as const,
  githubBranches: (repo: string) => ["platform", "github", "branches", repo] as const,
  jobs: (serverId: string) => ["platform", "servers", serverId, "jobs"] as const,
  metrics: (serverId: string) => ["platform", "servers", serverId, "metrics"] as const,
  ipv6: (serverId: string) => ["platform", "servers", serverId, "ipv6"] as const,
  volumes: (serverId: string) => ["platform", "servers", serverId, "volumes"] as const,
  images: (serverId: string) => ["platform", "servers", serverId, "images"] as const,
  backups: (serverId: string) => ["platform", "servers", serverId, "backups"] as const,
  firewalls: () => ["platform", "firewalls"] as const,
  health: (appId: string) => ["platform", "apps", appId, "health"] as const,
  crons: (appId: string) => ["platform", "apps", appId, "crons"] as const,
  deployWebhook: (appId: string) => ["platform", "apps", appId, "deploy-webhook"] as const,
};

function pollMs(transitioning: boolean) {
  return transitioning ? 3_000 : 30_000;
}

function isAgentOfflinePoll(server?: { status?: string | null; agent_connected?: boolean | null }) {
  if (!server || server.agent_connected !== false) return false;
  const status = String(server.status || "");
  return status !== "destroyed" && status !== "stopped";
}

export function usePlatformStatus() {
  return useQuery({
    queryKey: platformKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/platform/status");
      return res as { enabled: boolean };
    },
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
  });
}

export function usePlatformPlans() {
  return useQuery({
    queryKey: platformKeys.plans(),
    queryFn: async () => (await apiClient.get("/platform/plans")) as { plans: any[] },
  });
}

export function usePlatformRegions(planId?: string) {
  return useQuery({
    queryKey: platformKeys.regions(planId),
    enabled: Boolean(planId),
    queryFn: async () => {
      const q = planId ? `?planId=${encodeURIComponent(planId)}` : "";
      return (await apiClient.get(`/platform/regions${q}`)) as { regions: any[] };
    },
  });
}

export function usePlatformServers() {
  const query = useQuery({
    queryKey: platformKeys.servers(),
    queryFn: async () => (await apiClient.get("/platform/servers")) as { servers: any[] },
    refetchInterval: (q) => {
      const servers = q.state.data?.servers ?? [];
      return pollMs(
        servers.some((s: any) => isPlatformTransitioning(s.status) || isAgentOfflinePoll(s)),
      );
    },
  });
  return query;
}

export function usePlatformServer(id: string | undefined) {
  return useQuery({
    queryKey: platformKeys.server(id || ""),
    queryFn: async () => (await apiClient.get(`/platform/servers/${id}`)) as { server: any },
    enabled: Boolean(id),
    refetchInterval: (q) => {
      const server = q.state.data?.server;
      return pollMs(isPlatformTransitioning(server?.status) || isAgentOfflinePoll(server));
    },
  });
}

export function usePlatformApps(serverId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.apps(serverId || ""),
    queryFn: async () => (await apiClient.get(`/platform/servers/${serverId}/apps`)) as { apps: any[] },
    enabled: Boolean(serverId),
    refetchInterval: (q) => {
      const apps = q.state.data?.apps ?? [];
      return pollMs(apps.some((a: any) => isPlatformTransitioning(a.status) || a.status === "pending"));
    },
  });
}

export function usePlatformDeployments(appId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.deployments(appId || ""),
    queryFn: async () => (await apiClient.get(`/platform/apps/${appId}/deployments`)) as { deployments: any[] },
    enabled: Boolean(appId),
    refetchInterval: (q) => {
      const rows = q.state.data?.deployments ?? [];
      return pollMs(rows.some((d: any) => d.status === "queued" || d.status === "running"));
    },
  });
}

export function usePlatformDeployment(deploymentId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.deployment(deploymentId || ""),
    queryFn: async () => (await apiClient.get(`/platform/deployments/${deploymentId}`)) as { deployment: any },
    enabled: Boolean(deploymentId),
    refetchInterval: (q) => {
      const status = q.state.data?.deployment?.status;
      return status === "queued" || status === "running" ? 10_000 : false;
    },
  });
}

export function usePlatformDomains(appId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.domains(appId || ""),
    queryFn: async () => (await apiClient.get(`/platform/apps/${appId}/domains`)) as { domains: any[] },
    enabled: Boolean(appId),
    refetchInterval: (q) => {
      const domains = q.state.data?.domains ?? [];
      const inFlight = domains.some((d: any) => (
        d.kind === "custom"
        && (d.dns_status !== "verified" || d.ssl_status !== "active")
      ));
      return inFlight ? 15_000 : false;
    },
  });
}

export function usePlatformServerBackups(serverId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.backups(serverId || ""),
    queryFn: async () => (await apiClient.get(`/platform/servers/${serverId}/backups`)) as {
      enabled: boolean;
      backupPriceMonthly: number;
      schedule: { day: string | null; window: string | null } | null;
      lastSuccessful: string | null;
      automatic: any[];
      snapshot: any;
      snapshotInProgress: any;
    },
    enabled: Boolean(serverId),
    refetchInterval: (q) => {
      const data = q.state.data;
      const status = String(data?.snapshotInProgress?.status || data?.snapshot?.status || "");
      const inFlight = Boolean(data?.snapshotInProgress)
        || status === "pending"
        || status === "running"
        || status === "needsPostProcessing";
      return inFlight ? 10_000 : false;
    },
  });
}

export function usePlatformStore() {
  return useQuery({
    queryKey: platformKeys.store(),
    queryFn: async () => (await apiClient.get("/platform/store")) as { templates: any[] },
  });
}

export function usePlatformApp(appId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.app(appId || ""),
    queryFn: async () => (await apiClient.get(`/platform/apps/${appId}`)) as { app: any; domains: any[] },
    enabled: Boolean(appId),
    refetchInterval: (q) => pollMs(isPlatformTransitioning(q.state.data?.app?.status) || q.state.data?.app?.status === "pending"),
  });
}

export function usePlatformCrons(appId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.crons(appId || ""),
    queryFn: async () => (await apiClient.get(`/platform/apps/${appId}/crons`)) as { crons: any[] },
    enabled: Boolean(appId),
  });
}

export interface PlatformDeployWebhookInfo {
  enabled: boolean;
  url: string;
  createdAt: string | null;
  rotatedAt: string | null;
  lastUsedAt: string | null;
}

export function usePlatformDeployWebhook(appId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.deployWebhook(appId || ""),
    queryFn: async () => (await apiClient.get(`/platform/apps/${appId}/deploy-webhook`)) as PlatformDeployWebhookInfo,
    enabled: Boolean(appId),
    staleTime: 60 * 1000,
  });
}

export function usePlatformServerIpv6(serverId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.ipv6(serverId || ""),
    queryFn: async () =>
      (await apiClient.get(`/platform/servers/${serverId}/ipv6`)) as {
        ipv6: string | null;
        networking: {
          ipv6: string | null;
          slaac: { address: string | null; prefix: number | null; gateway: string | null; rdns: string | null } | null;
          linkLocal: { address: string | null; prefix: number | null } | null;
          ranges: Array<{ range: string | null; prefix: number | null }>;
          assignable: boolean;
        };
      },
    enabled: Boolean(serverId),
  });
}

export function usePlatformServerMetrics(serverId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.metrics(serverId || ""),
    queryFn: async () => (await apiClient.get(`/platform/servers/${serverId}/metrics`)) as {
      metrics: Record<string, number>;
      agentVersion?: string;
      lastHeartbeatAt?: string;
    },
    enabled: Boolean(serverId),
    refetchInterval: 30_000,
  });
}

export type PlatformAppHealth = "healthy" | "unhealthy" | "starting" | "none";

export function usePlatformAppHealth(appId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.health(appId || ""),
    queryFn: async () => (await apiClient.get(`/platform/apps/${appId}/health`)) as {
      health: PlatformAppHealth;
      state: string;
      queued?: boolean;
    },
    enabled: Boolean(appId),
    refetchInterval: 30_000,
  });
}

export function usePlatformGithub() {
  return useQuery({
    queryKey: platformKeys.github(),
    queryFn: async () => (await apiClient.get("/platform/github/status")) as any,
  });
}

export function usePlatformGithubRepos(enabled: boolean) {
  return useQuery({
    queryKey: platformKeys.githubRepos(),
    queryFn: async () => (await apiClient.get("/platform/github/repos")) as { repos: any[] },
    enabled,
  });
}

export function usePlatformGithubBranches(repo: string | undefined) {
  return useQuery({
    queryKey: platformKeys.githubBranches(repo || ""),
    queryFn: async () =>
      (await apiClient.get(`/platform/github/branches?repo=${encodeURIComponent(repo || "")}`)) as {
        branches: Array<{ name: string }>;
      },
    enabled: Boolean(repo),
  });
}

export function usePlatformJobs(serverId: string | undefined) {
  return useQuery({
    queryKey: platformKeys.jobs(serverId || ""),
    queryFn: async () => (await apiClient.get(`/platform/servers/${serverId}/jobs`)) as { jobs: any[] },
    enabled: Boolean(serverId),
    refetchInterval: (q) => {
      const jobs = q.state.data?.jobs ?? [];
      return pollMs(jobs.some((j: any) => j.status === "queued" || j.status === "running"));
    },
  });
}

export function usePlatformFirewalls(enabled = true) {
  return useQuery({
    queryKey: platformKeys.firewalls(),
    queryFn: async () =>
      (await apiClient.get("/platform/firewalls")) as {
        firewalls: Array<{
          id: number;
          label: string;
          status: string;
          linodeId: number;
          vpsInstanceId: string;
          vpsLabel: string;
          platform_server_id: string;
          platform_server_label: string;
          target_kind: "platform";
          rules: {
            inbound_policy?: string;
            outbound_policy?: string;
            inbound?: Array<{
              protocol?: string;
              ports?: string;
              action?: string;
              label?: string;
              addresses?: { ipv4?: string[]; ipv6?: string[] };
            }>;
            outbound?: Array<{
              protocol?: string;
              ports?: string;
              action?: string;
              label?: string;
              addresses?: { ipv4?: string[]; ipv6?: string[] };
            }>;
          };
          protectedInboundPorts?: number[];
        }>;
      },
    enabled,
  });
}
