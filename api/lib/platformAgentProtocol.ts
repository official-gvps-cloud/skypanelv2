/**
 * Frozen App Platform agent job/event contract.
 * Control plane and agent/ must stay in sync with these types.
 */

export type PlatformDeployType = 'docker';

export type PlatformAgentJobAction =
  | 'app.deploy'
  | 'app.stop'
  | 'app.start'
  | 'app.restart'
  | 'app.delete'
  | 'app.logs'
  | 'app.logs.stream'
  | 'app.logs.stop'
  | 'app.exec'
  | 'app.cron.sync'
  | 'app.domains.sync'
  | 'app.health'
  | 'domain.tls_check'
  | 'caddy.reload'
  | 'health'
  | 'agent.reinstall'
  | 'agent.update'
  | 'server.stack.install'
  | 'server.stats'
  | 'server.prune'
  | 'server.images.list'
  | 'server.images.pull'
  | 'server.images.remove'
  | 'server.update'
  | 'server.logs.stream'
  | 'server.logs.stop'
  | 'server.logs.get';

export interface PlatformAgentHello {
  type: 'hello';
  serverId: string;
  token: string;
  /** Reported since agent 1.8.1; older agents omit it and the heartbeat backfills. */
  agentVersion?: string;
}

/** Latest host snapshot. Persisted to `platform_servers.metrics`, not a time series. */
export interface PlatformHostMetrics {
  cpuPercent?: number;
  memTotalBytes?: number;
  memFreeBytes?: number;
  diskTotalBytes?: number;
  diskFreeBytes?: number;
  loadAvg1?: number;
  uptimeSeconds?: number;
  containersRunning?: number;
  containersTotal?: number;
}

export interface PlatformAgentHeartbeat {
  type: 'heartbeat';
  dockerOk: boolean;
  /** @deprecated always true; kept optional so older agents still heartbeat */
  nixpacksOk?: boolean;
  caddyOk: boolean;
  diskFreeBytes?: number;
  memFreeBytes?: number;
  agentVersion?: string;
  metrics?: PlatformHostMetrics;
}

export interface PlatformAppResourceLimits {
  cpus?: number;
  memoryMb?: number;
}

export interface PlatformDomainOptions {
  hostname: string;
  basicAuthUser?: string;
  /** bcrypt hash — never the raw password. */
  basicAuthHash?: string;
  wwwRedirect?: boolean;
}

export interface PlatformAppDeployPayload {
  deploy_type: PlatformDeployType;
  appId: string;
  slug: string;
  kind: 'git' | 'image' | 'template';
  hostnames: string[];
  /** Same set as `hostnames`, with per-domain Caddy options. Preferred when present. */
  domains?: PlatformDomainOptions[];
  image?: string;
  registryUser?: string;
  registryPassword?: string;
  gitCloneUrl?: string;
  gitToken?: string;
  gitSha?: string;
  gitBranch?: string;
  dockerfilePath?: string;
  composeYaml?: string;
  env?: Record<string, string>;
  /**
   * Control-plane deployment row id. Newer agents stream `log.chunk` frames
   * keyed by this value (`streamId`) while `app.deploy` runs so the panel can
   * tail the build over the existing agent mux. Older agents ignore it.
   */
  deploymentId?: string;
  /**
   * Service Caddy proxies and the container port behind it. Both are resolved
   * control-plane side so the agent never guesses which service is the web one.
   */
  webService?: string;
  webPort?: number;
  extraPorts?: import('./platformCompose.js').PlatformPublishedPort[];
  restartPolicy?: string;
  resources?: PlatformAppResourceLimits;
}

export interface PlatformAgentJob {
  type: 'job';
  id: string;
  action: PlatformAgentJobAction;
  payload: PlatformAppDeployPayload | Record<string, unknown>;
}

export interface PlatformAgentJobResult {
  type: 'job.result';
  id: string;
  status: 'succeeded' | 'failed';
  log?: string;
  digest?: string;
  error?: string;
}

/**
 * Multiplexed sub-streams (live logs, console) ride the one agent WSS
 * connection alongside the job protocol, keyed by `streamId` rather than a
 * job id, since they emit many frames instead of one result.
 */
export interface PlatformAgentLogChunk {
  type: 'log.chunk';
  streamId: string;
  /** Present for app compose logs; omitted for host (agent/Caddy/Docker/first-boot) logs. */
  appId?: string;
  /** Present when a host-log session merges several sources — tags this chunk's origin. */
  source?: string;
  data: string;
}

export interface PlatformAgentLogEnd {
  type: 'log.end';
  streamId: string;
  error?: string;
  /** True when a newer stream replaced this one — the end is final, the client must not reconnect. */
  superseded?: boolean;
}

export interface PlatformAgentExecData {
  type: 'exec.data';
  streamId: string;
  data: string;
}

export interface PlatformAgentExecExit {
  type: 'exec.exit';
  streamId: string;
  code: number | null;
  error?: string;
}

export interface PlatformAgentExecStdin {
  type: 'exec.stdin';
  streamId: string;
  data: string;
}

export interface PlatformAgentExecClose {
  type: 'exec.close';
  streamId: string;
}

export interface PlatformAgentExecResize {
  type: 'exec.resize';
  streamId: string;
  cols: number;
  rows: number;
}

export interface PlatformAgentPing {
  type: 'ping';
}

export interface PlatformAgentPong {
  type: 'pong';
}

export type PlatformAgentInbound =
  | PlatformAgentHello
  | PlatformAgentHeartbeat
  | PlatformAgentJobResult
  | PlatformAgentLogChunk
  | PlatformAgentLogEnd
  | PlatformAgentExecData
  | PlatformAgentExecExit
  | PlatformAgentPong;

export type PlatformAgentOutbound =
  | PlatformAgentJob
  | PlatformAgentExecStdin
  | PlatformAgentExecClose
  | PlatformAgentExecResize
  | PlatformAgentPing;
