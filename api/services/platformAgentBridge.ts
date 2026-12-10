import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'crypto';
import type { Server, IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { query } from '../lib/database.js';
import { tokensMatch } from '../lib/platformTokens.js';
import { capPlatformLog, redactPlatformLog } from '../lib/platformLogRedact.js';
import type { PlatformAgentInbound, PlatformAgentJob } from '../lib/platformAgentProtocol.js';
import {
  claimQueuedJobs,
  markJobFinished,
  maybeLogPlatformServerReady,
  requeueJob,
  setPlatformJobKicker,
} from './platformJobs.js';
import { logActivity } from './activityLogger.js';
import { enqueueDomainTlsChecks, enqueueDomainTlsCheckRetry } from './platformAppService.js';

const sockets = new Map<string, WebSocket>();
let wssRef: WebSocketServer | null = null;
const PING_INTERVAL_MS = 20_000;
const PONG_TIMEOUT_MS = 45_000;

/**
 * Multiplexed sub-streams (live logs, console) are keyed by `streamId` and
 * ride the same agent socket as jobs. A `job.result` whose id matches a
 * registered listener is routed here instead of `applyAgentJobResult`, since
 * these streams have no `platform_jobs` row to update.
 */
type StreamListener = (msg: Record<string, unknown>) => void;
const streamListeners = new Map<string, Set<StreamListener>>();
/** streamId → owning server, so streams riding a dead agent socket can be failed. */
const streamServers = new Map<string, string>();

export function registerStreamListener(streamId: string, serverId: string, cb: StreamListener) {
  let set = streamListeners.get(streamId);
  if (!set) {
    set = new Set();
    streamListeners.set(streamId, set);
  }
  set.add(cb);
  streamServers.set(streamId, serverId);
}

export function unregisterStreamListener(streamId: string, cb?: StreamListener) {
  streamServers.delete(streamId);
  if (!cb) {
    streamListeners.delete(streamId);
    return;
  }
  const set = streamListeners.get(streamId);
  if (!set) return;
  set.delete(cb);
  if (set.size === 0) streamListeners.delete(streamId);
}

/**
 * An agent socket dying kills every sub-stream riding it — the SSE responses
 * and consoles would otherwise hang on their heartbeats forever. Listeners
 * ignore frame types they don't handle, so a log stream only reacts to the
 * synthetic log.end and a console session only to the exec.exit.
 */
function failServerStreams(serverId: string, reason: string) {
  for (const [streamId, ownerServerId] of streamServers) {
    if (ownerServerId !== serverId) continue;
    const set = streamListeners.get(streamId);
    if (!set) {
      streamServers.delete(streamId);
      continue;
    }
    for (const listener of set) {
      try {
        listener({ type: 'log.end', streamId, error: reason });
        listener({ type: 'exec.exit', streamId, code: 1000, error: reason });
      } catch (err) {
        console.warn('[platform-agent] stream listener threw on teardown', streamId, err);
      }
    }
    streamListeners.delete(streamId);
    streamServers.delete(streamId);
  }
}

function notifyStreamListeners(streamId: string | undefined, msg: Record<string, unknown>): boolean {
  if (!streamId) return false;
  const set = streamListeners.get(streamId);
  if (!set || set.size === 0) return false;
  for (const listener of set) listener(msg);
  return true;
}

type VersionListener = (serverId: string, version: string) => void;
const versionListeners = new Set<VersionListener>();

/**
 * Fires after an agent's version is committed to platform_servers (hello or
 * heartbeat). The host-log hub subscribes so an agent-only session started
 * against a not-yet-reported version is promoted the moment a merged-capable
 * one lands — the registry exists so the bridge never imports the hub.
 */
export function onAgentVersionReported(cb: VersionListener): () => void {
  versionListeners.add(cb);
  return () => versionListeners.delete(cb);
}

function notifyVersionReported(serverId: string, version: string) {
  for (const cb of versionListeners) {
    try {
      cb(serverId, version);
    } catch (err) {
      console.warn('[platform-agent] version listener threw', serverId, err);
    }
  }
}

export function isAgentConnected(serverId: string): boolean {
  const ws = sockets.get(serverId);
  return Boolean(ws && ws.readyState === WebSocket.OPEN);
}

/** Drop a stale agent socket (enroll/reinstall rotated the device token). */
export function disconnectAgent(serverId: string, reason = 'rotated') {
  const ws = sockets.get(serverId);
  failServerStreams(serverId, 'Agent connection lost');
  if (!ws) return;
  sockets.delete(serverId);
  try {
    ws.close(4000, reason);
  } catch {
    // ignore
  }
}

/** Send a raw frame directly to a connected agent, bypassing the job queue — for interactive streams that need immediate delivery. */
export function sendToAgent(serverId: string, message: Record<string, unknown>): boolean {
  const ws = sockets.get(serverId);
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(message));
  return true;
}

/**
 * Fire-and-forget control jobs (stream teardown, etc.) have no platform_jobs
 * row, so their acks must not fall through to applyAgentJobResult — that path
 * burns a platform_jobs SELECT + no-op UPDATE per ack. Tracked here and
 * consumed in the job.result handler below.
 */
const controlJobAcks = new Set<string>();

/** Send a control job whose ack is dropped instead of applied to the persisted-job pipeline. */
export function sendControlJob(serverId: string, action: string, payload: Record<string, unknown>): boolean {
  const id = crypto.randomUUID();
  controlJobAcks.add(id);
  // Acks can only arrive on a live socket; entries for a dead socket would
  // never be consumed, so cap the set. A rare false clear only restores the
  // pre-set behavior (one harmless applyAgentJobResult no-op).
  if (controlJobAcks.size > 512) controlJobAcks.clear();
  const sent = sendToAgent(serverId, { type: 'job', id, action, payload });
  if (!sent) controlJobAcks.delete(id);
  return sent;
}

function parsePath(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url, 'http://localhost');
    return u.pathname === '/api/platform/agent' || u.pathname === '/api/platform/agent/';
  } catch {
    return false;
  }
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string) {
  if (socket.destroyed) return;
  try {
    socket.write(`HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\n\r\n`);
  } catch {
    // ignore
  }
  socket.destroy();
}

async function authenticateDevice(
  serverId: string,
  token: string,
): Promise<{ organizationId: string } | null> {
  const result = await query(
    `SELECT c.device_token_hash, s.organization_id
     FROM platform_agent_credentials c
     JOIN platform_servers s ON s.id = c.server_id
     WHERE c.server_id = $1`,
    [serverId],
  );
  const row = result.rows[0];
  if (!row || !tokensMatch(token, row.device_token_hash)) return null;
  const organizationId = String(row.organization_id || '');
  if (!organizationId) return null;
  return { organizationId };
}

async function pushJobs(serverId: string) {
  const ws = sockets.get(serverId);
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const jobs = await claimQueuedJobs(serverId, 5);
  for (const job of jobs) {
    if (job.action === 'app.deploy' && job.deployment_id) {
      await query(
        `UPDATE platform_deployments
         SET status = 'running', started_at = COALESCE(started_at, now())
         WHERE id = $1 AND status = 'queued'`,
        [job.deployment_id],
      );
    }
    const payload = { ...(job.payload || {}) } as Record<string, unknown>;
    delete payload.notBefore;
    delete payload.tlsRetry;
    if (job.action === 'app.deploy' && job.deployment_id) {
      payload.deploymentId = job.deployment_id;
    }
    const outbound: PlatformAgentJob = {
      type: 'job',
      id: job.id,
      action: job.action,
      payload,
    };
    try {
      ws.send(JSON.stringify(outbound));
    } catch (err) {
      console.warn('[platform-agent] job send failed, requeue', job.id, err);
      await requeueJob(job.id, serverId);
    }
  }
}

export async function applyAgentJobResult(serverId: string, msg: PlatformAgentInbound & { type: 'job.result' }) {
  const jobRow = (await query(
    `SELECT action, app_id, deployment_id, payload FROM platform_jobs WHERE id = $1 AND server_id = $2`,
    [msg.id, serverId],
  )).rows[0];
  const persistedLog = msg.log ? capPlatformLog(redactPlatformLog(msg.log)) : null;
  await markJobFinished(msg.id, serverId, msg.status, msg.error || null, persistedLog);

  const action = String(jobRow?.action || '');
  const isDeploy = action === 'app.deploy';
  const isStop = action === 'app.stop';
  const isStart = action === 'app.start';
  const isDelete = action === 'app.delete';
  const isStackInstall = action === 'server.stack.install';
  const isTlsCheck = action === 'domain.tls_check';

  if (isDeploy && msg.status === 'succeeded') {
    await query(
      `UPDATE platform_deployments d
       SET status = 'succeeded',
           image_digest = COALESCE($2, d.image_digest),
           finished_at = now(),
           log_text = COALESCE($3, d.log_text)
       FROM platform_jobs j
       WHERE j.id = $1 AND j.deployment_id = d.id`,
      [msg.id, msg.digest || null, persistedLog],
    );
    await query(
      `UPDATE platform_apps a
       SET status = 'running', updated_at = now()
       FROM platform_jobs j
       WHERE j.id = $1 AND j.app_id = a.id`,
      [msg.id],
    );
    if (jobRow?.app_id) {
      await query(`UPDATE platform_app_domains SET ssl_status = 'pending' WHERE app_id = $1`, [jobRow.app_id]);
      await enqueueDomainTlsChecks(jobRow.app_id).catch((err) => {
        console.warn('[platform-agent] failed to queue TLS checks', err);
      });
    }
    await logDeployOutcome(jobRow?.app_id, 'succeeded');
  } else if (isDeploy && msg.status === 'failed') {
    await query(
      `UPDATE platform_deployments d
       SET status = 'failed', error_message = $2, finished_at = now(), log_text = COALESCE($3, d.log_text)
       FROM platform_jobs j
       WHERE j.id = $1 AND j.deployment_id = d.id`,
      [msg.id, msg.error || 'deploy failed', persistedLog],
    );
    await query(
      `UPDATE platform_apps a
       SET status = 'failed', updated_at = now()
       FROM platform_jobs j
       WHERE j.id = $1 AND j.app_id = a.id`,
      [msg.id],
    );
    await logDeployOutcome(jobRow?.app_id, 'failed', msg.error);
  } else if (isStop && msg.status === 'succeeded') {
    await query(
      `UPDATE platform_apps a SET status = 'stopped', updated_at = now()
       FROM platform_jobs j WHERE j.id = $1 AND j.app_id = a.id`,
      [msg.id],
    );
  } else if (isStart && msg.status === 'succeeded') {
    await query(
      `UPDATE platform_apps a SET status = 'running', updated_at = now()
       FROM platform_jobs j WHERE j.id = $1 AND j.app_id = a.id`,
      [msg.id],
    );
  } else if (isDelete && msg.status === 'succeeded') {
    await query(
      `UPDATE platform_apps a SET status = 'deleted', updated_at = now()
       FROM platform_jobs j WHERE j.id = $1 AND j.app_id = a.id`,
      [msg.id],
    );
  } else if (isStackInstall) {
    const slug = (jobRow?.payload as { slug?: string } | undefined)?.slug;
    if (msg.status === 'succeeded' && slug) {
      await query(
        `UPDATE platform_servers
         SET stack_slug = $2, stack_installed_at = now(), status = 'ready', agent_error = NULL, updated_at = now()
         WHERE id = $1`,
        [serverId, slug],
      );
      await logStackOutcome(serverId, slug, 'succeeded');
    } else if (msg.status === 'failed') {
      await query(
        `UPDATE platform_servers
         SET status = 'degraded', agent_error = $2, updated_at = now()
         WHERE id = $1`,
        [serverId, msg.error || 'Stack install failed'],
      );
      await logStackOutcome(serverId, slug || 'unknown', 'failed', msg.error);
    }
  } else if (isTlsCheck) {
    const tlsPayload = jobRow?.payload as { domainId?: string; hostname?: string; tlsRetry?: number } | undefined;
    const domainId = tlsPayload?.domainId;
    const retry = Number(tlsPayload?.tlsRetry || 0);
    if (domainId && msg.status !== 'succeeded' && retry < 1 && jobRow?.app_id) {
      await enqueueDomainTlsCheckRetry({
        serverId,
        appId: jobRow.app_id,
        domainId,
        hostname: String(tlsPayload?.hostname || ''),
      }).catch((err) => {
        console.warn('[platform-agent] failed to requeue TLS check', err);
      });
    } else if (domainId) {
      await query(
        `UPDATE platform_app_domains SET ssl_status = $2, updated_at = now() WHERE id = $1`,
        [domainId, msg.status === 'succeeded' ? 'active' : 'error'],
      );
    }
  }
  return jobRow as { action?: string; app_id?: string; deployment_id?: string; payload?: unknown } | undefined;
}

/**
 * Fires the generic activity → Discord/Slack/SSE pipeline (see
 * notify_new_activity() in activityLogger.ts) so admins can subscribe to
 * deploy outcomes the same way they already do for VPS/hosting events.
 */
async function logDeployOutcome(appId: string | undefined, outcome: 'succeeded' | 'failed', error?: string) {
  if (!appId) return;
  const row = (await query(
    `SELECT a.name, a.organization_id, s.label AS server_label
     FROM platform_apps a JOIN platform_servers s ON s.id = a.server_id
     WHERE a.id = $1`,
    [appId],
  )).rows[0];
  if (!row) return;
  await logActivity({
    userId: '00000000-0000-0000-0000-000000000000',
    organizationId: row.organization_id,
    eventType: outcome === 'succeeded' ? 'platform.app.deploy_succeeded' : 'platform.app.deploy_failed',
    entityType: 'platform_app',
    entityId: appId,
    message: outcome === 'succeeded'
      ? `Deploy succeeded for ${row.name} on ${row.server_label}`
      : `Deploy failed for ${row.name} on ${row.server_label}: ${error || 'unknown error'}`,
    status: outcome === 'succeeded' ? 'success' : 'error',
  });
}

async function logStackOutcome(serverId: string, slug: string, outcome: 'succeeded' | 'failed', error?: string) {
  const row = (await query(`SELECT label, organization_id FROM platform_servers WHERE id = $1`, [serverId])).rows[0];
  if (!row) return;
  await logActivity({
    userId: '00000000-0000-0000-0000-000000000000',
    organizationId: row.organization_id,
    eventType: outcome === 'succeeded' ? 'platform.stack.installed' : 'platform.stack.install_failed',
    entityType: 'platform_server',
    entityId: serverId,
    message: outcome === 'succeeded'
      ? `${slug} installed on ${row.label}`
      : `${slug} install failed on ${row.label}: ${error || 'unknown error'}`,
    status: outcome === 'succeeded' ? 'success' : 'error',
  });
}

export function getPlatformAgentBridge() {
  return wssRef ? { kick: (serverId: string) => { void pushJobs(serverId); } } : null;
}

export function initPlatformAgentBridge(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  wssRef = wss;
  setPlatformJobKicker((serverId) => { void pushJobs(serverId); });
  console.log('[platform-agent] WebSocket agent bridge initialized');

  const heartbeat = setInterval(() => {
    for (const [id, ws] of sockets) {
      const lastPong = (ws as WebSocket & { lastPongAt?: number }).lastPongAt || 0;
      if (lastPong && Date.now() - lastPong > PONG_TIMEOUT_MS) {
        sockets.delete(id);
        try { ws.terminate(); } catch { /* ignore */ }
        continue;
      }
      if (ws.readyState === WebSocket.OPEN) {
        try { ws.ping(); } catch { /* ignore */ }
        try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
      }
    }
  }, PING_INTERVAL_MS);
  heartbeat.unref?.();

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    if (!parsePath(req.url)) {
      return;
    }
    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch (err) {
      console.warn('[platform-agent] upgrade failed', err);
      rejectUpgrade(socket, 500, 'Internal Server Error');
    }
  });

  wss.on('connection', (ws) => {
    let serverId: string | null = null;
    let organizationId: string | null = null;
    let authed = false;
    (ws as WebSocket & { lastPongAt?: number }).lastPongAt = Date.now();
    ws.on('pong', () => {
      (ws as WebSocket & { lastPongAt?: number }).lastPongAt = Date.now();
    });

    ws.on('message', async (raw) => {
      (ws as WebSocket & { lastPongAt?: number }).lastPongAt = Date.now();
      let msg: PlatformAgentInbound;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.type === 'pong') return;
      if (msg.type === 'hello') {
        const auth = await authenticateDevice(msg.serverId, msg.token);
        if (!auth) {
          ws.close(4401, 'unauthorized');
          return;
        }
        serverId = msg.serverId;
        organizationId = auth.organizationId;
        authed = true;
        const previous = sockets.get(serverId);
        if (previous && previous !== ws) {
          try { previous.close(4000, 'replaced'); } catch { /* ignore */ }
        }
        sockets.set(serverId, ws);
        // First-boot hello burns the enroll hash so a stolen token cannot
        // re-enroll. A queued/running reinstall still needs that hash for
        // bootstrap.sh — leave it until POST /enroll consumes it.
        const reinstallInFlight = (await query(
          `SELECT 1 FROM platform_jobs
           WHERE server_id = $1
             AND action IN ('agent.reinstall', 'agent.update')
             AND status IN ('queued', 'running')
           LIMIT 1`,
          [serverId],
        )).rows.length > 0;
        if (!reinstallInFlight) {
          await query(
            `UPDATE platform_agent_credentials
             SET enroll_token_hash = NULL,
                 enroll_used_at = COALESCE(enroll_used_at, now()),
                 updated_at = now()
             WHERE server_id = $1 AND enroll_token_hash IS NOT NULL`,
            [serverId],
          );
        }
        const previousStatus = (await query(
          `SELECT status FROM platform_servers WHERE id = $1 AND organization_id = $2`,
          [serverId, organizationId],
        )).rows[0]?.status as string | undefined;
        const stackInstalling = (await query(
          `SELECT 1 FROM platform_jobs
           WHERE server_id = $1 AND action = 'server.stack.install' AND status IN ('queued', 'running')
           LIMIT 1`,
          [serverId],
        )).rows.length > 0;
        const keepInstalling = stackInstalling || reinstallInFlight;
        await query(
          `UPDATE platform_servers
           SET agent_enrolled_at = COALESCE(agent_enrolled_at, now()),
               last_heartbeat_at = now(),
               status = CASE
                 WHEN status IN ('provisioning', 'degraded', 'stopped', 'booting', 'rebooting') THEN 'ready'
                 WHEN status = 'installing' AND NOT $2::boolean THEN 'ready'
                 ELSE status
               END,
               agent_version = COALESCE($4, agent_version),
               agent_error = NULL,
               updated_at = now()
           WHERE id = $1 AND organization_id = $3 AND status <> 'destroyed'`,
          [serverId, keepInstalling, organizationId, msg.agentVersion || null],
        );
        if (msg.agentVersion) notifyVersionReported(serverId, msg.agentVersion);
        await maybeLogPlatformServerReady(serverId, previousStatus, organizationId);
        await pushJobs(serverId);
        return;
      }
      if (!authed || !serverId || !organizationId) return;

      if (msg.type === 'heartbeat') {
        const server = (await query(
          `SELECT status, stack_slug FROM platform_servers WHERE id = $1 AND organization_id = $2`,
          [serverId, organizationId],
        )).rows[0];
        const stackInstalling = (await query(
          `SELECT 1 FROM platform_jobs
           WHERE server_id = $1 AND action = 'server.stack.install' AND status IN ('queued', 'running')
           LIMIT 1`,
          [serverId],
        )).rows.length > 0;
        // Grandfathered stack hosts (EasyPanel etc.) disabled our Caddy on
        // purpose. Heartbeat must not treat caddyOk=false as a dead agent.
        const stackManaged = Boolean(server?.stack_slug);
        const unhealthy = stackManaged ? !msg.dockerOk : (!msg.dockerOk || !msg.caddyOk);
        const next = (server?.status === 'suspended' || server?.status === 'destroyed' || server?.status === 'stopped')
          ? server.status
          : (unhealthy ? 'degraded' : 'ready');
        await query(
          `UPDATE platform_servers
           SET last_heartbeat_at = now(),
               status = CASE
                 WHEN status = 'provisioning' THEN status
                 WHEN status = 'installing' AND $5::boolean THEN status
                 ELSE $2
               END,
               agent_version = COALESCE($3, agent_version),
               metrics = COALESCE($4::jsonb, metrics), updated_at = now()
           WHERE id = $1 AND organization_id = $6 AND status NOT IN ('destroyed', 'suspended', 'stopped')`,
          [serverId, next, msg.agentVersion || null, msg.metrics ? JSON.stringify(msg.metrics) : null, stackInstalling, organizationId],
        );
        if (msg.agentVersion) notifyVersionReported(serverId, msg.agentVersion);
        await maybeLogPlatformServerReady(serverId, server?.status, organizationId);
        await pushJobs(serverId);
        return;
      }

      // Multiplexed sub-stream frames (live logs, console) — routed to whoever
      // is holding that streamId, never through the persisted-job pipeline.
      // A listener (an SSE res.write, a WS console send) can throw if its
      // client connection died in the same tick this frame arrived; one bad
      // listener must not kill message processing for every other stream
      // riding this same agent socket.
      if (
        msg.type === 'log.chunk' || msg.type === 'log.end'
        || msg.type === 'exec.data' || msg.type === 'exec.exit'
      ) {
        const streamMsg = msg as unknown as { streamId: string };
        try {
          notifyStreamListeners(streamMsg.streamId, msg as unknown as Record<string, unknown>);
        } catch (err) {
          console.warn('[platform-agent] stream listener threw', streamMsg.streamId, err);
        }
        return;
      }

      if (msg.type === 'job.result') {
        const streamMsg = msg as { id: string };
        if (controlJobAcks.delete(streamMsg.id)) return;
        try {
          if (notifyStreamListeners(streamMsg.id, msg as unknown as Record<string, unknown>)) {
            return;
          }
        } catch (err) {
          console.warn('[platform-agent] stream listener threw', streamMsg.id, err);
          return;
        }
        const jobRow = await applyAgentJobResult(serverId, msg);
        if (jobRow?.action === 'app.deploy' && jobRow.deployment_id) {
          try {
            notifyStreamListeners(String(jobRow.deployment_id), msg as unknown as Record<string, unknown>);
          } catch (err) {
            console.warn('[platform-agent] stream listener threw', jobRow.deployment_id, err);
          }
        }
        return;
      }
    });

    ws.on('close', () => {
      if (serverId && sockets.get(serverId) === ws) sockets.delete(serverId);
      if (serverId) failServerStreams(serverId, 'Agent connection lost');
    });
  });
}
