import crypto from 'crypto';
import type { Request, Response } from 'express';
import { query } from '../lib/database.js';
import { HOST_LOG_SOURCES } from '../lib/platformHostLogs.js';
import {
  onAgentVersionReported,
  registerStreamListener,
  sendControlJob,
  sendToAgent,
  unregisterStreamListener,
} from './platformAgentBridge.js';

/**
 * Host-log fan-out hub.
 *
 * The panel keeps exactly ONE agent log session per server (merged "all"
 * sources on agents >= 1.8.0, agent-only on older ones) and fans frames out
 * to any number of viewer SSE responses. Viewers attach and detach freely —
 * switching source or tail in the browser is a client-side filter and never
 * opens, closes, or restarts anything, so rapid tab clicking cannot churn
 * connections, journalctl children, or the agent session.
 *
 * Frame contract on the viewer SSE (identical shape to the old per-viewer
 * stream): `data: {data, source}` batches, `event: meta` with the sources
 * this agent can stream, `event: logerror` / `event: end` (non-terminal —
 * the client may reconnect with backoff).
 */

/** Initial journalctl replay requested from the agent when a session starts. */
const HOST_LOG_SESSION_TAIL = 1000;
/** Stop the agent session this long after the last viewer detaches. */
const HOST_LOG_IDLE_STOP_MS = 60_000;
/** Viewer SSEs are cheap subscribers — cap is per server across all browsers. */
export const HOST_LOG_MAX_VIEWERS_PER_SERVER = 6;
/** Coalescing window for fan-out writes — bursts become one frame per source. */
const LOG_FLUSH_MS = 75;
const LOG_FLUSH_BYTES = 16 * 1024;
/** A browser that stops draining its socket for this long gets dropped. */
const LOG_SLOW_CLIENT_MS = 30_000;
const HEARTBEAT_MS = 20_000;
/** Server-side history ring so new subscribers get an instant replay. */
const RING_MAX_BYTES = 384 * 1024;
/** Merged all-source streaming arrived with agent 1.8.0. */
const MERGED_SOURCES_MIN_VERSION = [1, 8, 0];

/**
 * Monotonic arrival-order token for agent session starts, seeded from
 * Date.now() so an API restart can never mint epochs lower than what
 * long-lived agents already remember.
 */
let hostLogSessionEpoch = Date.now();

type HostLogSession = {
  streamId: string;
  /** 'all' = merged tagged stream (agent >= 1.8.0); 'agent' = single unit. */
  source: 'all' | 'agent';
  dead: boolean;
};

type Viewer = {
  id: string;
  serverId: string;
  res: Response;
  pendingBySource: Map<string, string>;
  flushTimer: NodeJS.Timeout | null;
  pressuredSince: number;
  drainHooked: boolean;
  heartbeat: NodeJS.Timeout;
  closed: boolean;
};

type HostLogHub = {
  session: HostLogSession | null;
  startPromise: Promise<HostLogSession> | null;
  viewers: Map<string, Viewer>;
  /** Chronological {source, text} batches — preserves cross-source order. */
  ring: Array<{ source: string; text: string }>;
  ringBytes: number;
  idleTimer: NodeJS.Timeout | null;
};

const hubs = new Map<string, HostLogHub>();

export function hostLogHubViewerCount(serverId: string): number {
  return hubs.get(serverId)?.viewers.size ?? 0;
}

function ensureHub(serverId: string): HostLogHub {
  let hub = hubs.get(serverId);
  if (!hub) {
    hub = {
      session: null,
      startPromise: null,
      viewers: new Map(),
      ring: [],
      ringBytes: 0,
      idleTimer: null,
    };
    hubs.set(serverId, hub);
  }
  return hub;
}

function parseVersion(version: string | null | undefined): number[] | null {
  if (!version) return null;
  const parts = String(version).split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length < 3 || parts.some((p) => Number.isNaN(p))) return null;
  return parts.slice(0, 3);
}

function versionAtLeast(version: number[] | null, min: number[]): boolean {
  if (!version) return false;
  for (let i = 0; i < min.length; i += 1) {
    const v = version[i] ?? 0;
    if (v > min[i]) return true;
    if (v < min[i]) return false;
  }
  return true;
}

/** Merged streaming requires agent >= 1.8.0 (heartbeat-reported version). */
async function agentSupportsMerged(serverId: string): Promise<boolean> {
  const row = (await query(
    `SELECT agent_version FROM platform_servers WHERE id = $1`,
    [serverId],
  )).rows[0];
  return versionAtLeast(parseVersion(row?.agent_version), MERGED_SOURCES_MIN_VERSION);
}

function appendRing(hub: HostLogHub, source: string, text: string): void {
  hub.ring.push({ source, text });
  hub.ringBytes += text.length;
  while (hub.ring.length > 1 && hub.ringBytes > RING_MAX_BYTES) {
    hub.ringBytes -= hub.ring[0].text.length;
    hub.ring.shift();
  }
}

// --- viewer write path -----------------------------------------------------

function writeFrame(viewer: Viewer, text: string): void {
  const res = viewer.res;
  if (res.writableEnded || res.destroyed) return;
  if (!res.write(text)) {
    if (!viewer.pressuredSince) {
      viewer.pressuredSince = Date.now();
      if (!viewer.drainHooked) {
        viewer.drainHooked = true;
        res.once('drain', () => {
          viewer.pressuredSince = 0;
          viewer.drainHooked = false;
        });
      }
    }
  } else {
    viewer.pressuredSince = 0;
  }
}

function flushViewer(viewer: Viewer): void {
  if (viewer.flushTimer) {
    clearTimeout(viewer.flushTimer);
    viewer.flushTimer = null;
  }
  const res = viewer.res;
  if (res.writableEnded || viewer.pendingBySource.size === 0) {
    viewer.pendingBySource.clear();
    return;
  }
  const grouped = viewer.pendingBySource;
  viewer.pendingBySource = new Map();
  for (const [src, text] of grouped) {
    const frame = src
      ? JSON.stringify({ data: text, source: src })
      : JSON.stringify({ data: text });
    writeFrame(viewer, `data: ${frame}\n\n`);
  }
}

function endViewer(viewer: Viewer): void {
  flushViewer(viewer);
  if (!viewer.res.writableEnded) viewer.res.end();
  destroyViewer(viewer.serverId, viewer.id);
}

function destroyViewer(serverId: string, viewerId: string): void {
  const hub = hubs.get(serverId);
  if (!hub) return;
  const viewer = hub.viewers.get(viewerId);
  if (!viewer) return;
  if (viewer.flushTimer) clearTimeout(viewer.flushTimer);
  clearInterval(viewer.heartbeat);
  hub.viewers.delete(viewerId);
  if (hub.viewers.size === 0) scheduleIdleStop(serverId);
}

function scheduleIdleStop(serverId: string): void {
  const hub = hubs.get(serverId);
  if (!hub || hub.idleTimer) return;
  hub.idleTimer = setTimeout(() => {
    hub.idleTimer = null;
    // Failure sweeps delete the hub while this timer is still armed; a
    // reconnecting client then creates a successor hub. Never stop the
    // successor's session from a stale timer.
    if (hubs.get(serverId) !== hub) return;
    if (hub.viewers.size > 0) return;
    stopSession(serverId);
  }, HOST_LOG_IDLE_STOP_MS);
  hub.idleTimer.unref?.();
}

// --- agent session ---------------------------------------------------------

function stopSession(serverId: string): void {
  const hub = hubs.get(serverId);
  if (!hub) return;
  const session = hub.session;
  hub.session = null;
  hub.ring = [];
  hub.ringBytes = 0;
  if (session) {
    unregisterStreamListener(session.streamId);
    if (!session.dead) {
      sendControlJob(serverId, 'server.logs.stop', { streamId: session.streamId });
    }
  }
  if (hub.viewers.size === 0 && !hub.startPromise) hubs.delete(serverId);
}

function failSessionViewers(hub: HostLogHub, message: string): void {
  for (const viewer of hub.viewers.values()) {
    writeFrame(viewer, `event: logerror\ndata: ${JSON.stringify({ message })}\n\n`);
    writeFrame(viewer, `event: end\ndata: ${JSON.stringify({ error: message })}\n\n`);
    endViewer(viewer);
  }
}

/**
 * Self-heal for agent-only sessions started against a not-yet-reported
 * version (a brand-new server whose first heartbeat hadn't landed). Once
 * hello or heartbeat commits a merged-capable version, end viewers
 * non-terminally and stop the agent-only session — the client wrapper
 * reconnects within ~1s and the fresh subscribe starts a merged session
 * with the full source list. Idempotent: merged sessions and below-
 * threshold versions are no-ops.
 */
function promoteIfMerged(serverId: string, version: string | null | undefined): void {
  const hub = hubs.get(serverId);
  if (!hub?.session || hub.session.source !== 'agent') return;
  if (!versionAtLeast(parseVersion(version), MERGED_SOURCES_MIN_VERSION)) return;
  failSessionViewers(hub, 'Log session restarting');
  stopSession(serverId);
}

onAgentVersionReported((serverId, version) => promoteIfMerged(serverId, version));

function onAgentFrame(serverId: string, streamId: string, msg: Record<string, unknown>): void {
  const hub = hubs.get(serverId);
  if (!hub || hub.session?.streamId !== streamId) return;

  if (msg.type === 'job.result' && msg.status === 'failed') {
    // Session start failed on the agent (e.g. journal unavailable). Mark dead
    // and let viewers reconnect through the wrapper's backoff.
    hub.session = null;
    unregisterStreamListener(streamId);
    failSessionViewers(hub, String(msg.error || 'Agent job failed'));
    if (hub.viewers.size === 0 && !hub.startPromise) hubs.delete(serverId);
    return;
  }

  if (msg.type === 'log.chunk') {
    const src = typeof msg.source === 'string' && msg.source
      ? msg.source
      : String(hub.session.source);
    const text = String(msg.data ?? '');
    if (!text) return;
    appendRing(hub, src, text);
    for (const viewer of hub.viewers.values()) {
      viewer.pendingBySource.set(src, (viewer.pendingBySource.get(src) || '') + text);
      let buffered = 0;
      for (const chunk of viewer.pendingBySource.values()) buffered += chunk.length;
      if (buffered >= LOG_FLUSH_BYTES) {
        flushViewer(viewer);
      } else if (!viewer.flushTimer) {
        viewer.flushTimer = setTimeout(() => flushViewer(viewer), LOG_FLUSH_MS);
      }
    }
    return;
  }

  if (msg.type === 'log.end') {
    // Session ended (agent restart, journal exit, or an unexpected supersede
    // from a stray start). Either way this session is gone; viewers
    // reconnect and the next subscribe restarts it.
    hub.session = null;
    unregisterStreamListener(streamId);
    for (const viewer of hub.viewers.values()) {
      flushViewer(viewer);
      writeFrame(viewer, `event: end\ndata: ${JSON.stringify({ error: msg.error })}\n\n`);
      endViewer(viewer);
    }
    if (hub.viewers.size === 0 && !hub.startPromise) hubs.delete(serverId);
  }
}

async function ensureSession(serverId: string): Promise<HostLogSession> {
  const hub = ensureHub(serverId);
  if (hub.session && !hub.session.dead) return hub.session;
  if (hub.startPromise) return hub.startPromise;

  hub.startPromise = (async () => {
    // Epoch is minted before this IIFE's first await so overlapping calls can
    // never reorder the tokens the agent uses to reject stale starts.
    const epoch = ++hostLogSessionEpoch;
    const mergedOk = await agentSupportsMerged(serverId);
    const source: 'all' | 'agent' = mergedOk ? 'all' : 'agent';
    const streamId = crypto.randomUUID();
    registerStreamListener(streamId, serverId, (msg) => onAgentFrame(serverId, streamId, msg));
    const sent = sendToAgent(serverId, {
      type: 'job',
      id: streamId,
      action: 'server.logs.stream',
      payload: { source, streamId, tail: HOST_LOG_SESSION_TAIL, epoch },
    });
    if (!sent) {
      unregisterStreamListener(streamId);
      throw new Error('Agent is offline');
    }
    const session: HostLogSession = { streamId, source, dead: false };
    hub.session = session;
    return session;
  })();

  try {
    return await hub.startPromise;
  } catch (err) {
    // A failed start leaves no session — viewers get the error so the client
    // backoff (not a server loop) paces any retry.
    const hubNow = hubs.get(serverId);
    if (hubNow && hubNow.viewers.size === 0) hubs.delete(serverId);
    throw err;
  } finally {
    hub.startPromise = null;
  }
}

// --- public API ------------------------------------------------------------

/**
 * Attach a viewer SSE to the server's host-log stream. Headers must already
 * be flushed as text/event-stream. Resolves once the agent session is
 * dispatched; throws only if the agent cannot take the start job at all
 * (the route maps that to a terminal logerror + end for the client).
 */
export async function subscribeHostLogs(serverId: string, req: Request, res: Response): Promise<void> {
  const hub = ensureHub(serverId);
  if (hub.idleTimer) {
    clearTimeout(hub.idleTimer);
    hub.idleTimer = null;
  }

  // Register before awaiting the session so a session failure that fires
  // while we wait still sweeps this viewer up with an end frame instead of
  // leaving it hanging on heartbeats forever.
  const viewer: Viewer = {
    id: crypto.randomUUID(),
    serverId,
    res,
    pendingBySource: new Map(),
    flushTimer: null,
    pressuredSince: 0,
    drainHooked: false,
    heartbeat: setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        if (viewer.pressuredSince && Date.now() - viewer.pressuredSince > LOG_SLOW_CLIENT_MS) {
          // Browser stopped draining (tab parked, phone locked) — drop it
          // instead of buffering log output in memory forever.
          endViewer(viewer);
        } else if (!viewer.pressuredSince) {
          res.write(':heartbeat\n\n');
        }
      }
    }, HEARTBEAT_MS),
    closed: false,
  };
  viewer.heartbeat.unref?.();
  hub.viewers.set(viewer.id, viewer);

  const cleanup = () => {
    if (viewer.closed) return;
    viewer.closed = true;
    destroyViewer(serverId, viewer.id);
  };
  res.on('error', () => cleanup());
  req.on('close', () => cleanup());
  req.on('aborted', () => cleanup());

  let session: HostLogSession;
  try {
    session = await ensureSession(serverId);
  } catch (err) {
    endViewer(viewer);
    throw err;
  }
  if (hub.session !== session) {
    // The session died and a newer one may already be running; this viewer
    // missed the failure sweep, so end it — the client reconnects.
    writeFrame(viewer, `event: logerror\ndata: ${JSON.stringify({ message: 'Log session restarted' })}\n\n`);
    writeFrame(viewer, `event: end\ndata: ${JSON.stringify({ error: 'Log session restarted' })}\n\n`);
    endViewer(viewer);
    return;
  }

  // Tell the client which sources this agent can stream before any data, so
  // old agents show honest empty states instead of silent tabs.
  const sources = session.source === 'all'
    ? ['all', ...HOST_LOG_SOURCES]
    : ['agent'];
  writeFrame(viewer, `event: meta\ndata: ${JSON.stringify({ sources })}\n\n`);

  // Instant replay from the server-side ring, then live frames follow.
  for (const entry of hub.ring) {
    viewer.pendingBySource.set(entry.source, (viewer.pendingBySource.get(entry.source) || '') + entry.text);
  }
  let replayBytes = 0;
  for (const text of viewer.pendingBySource.values()) replayBytes += text.length;
  if (replayBytes >= LOG_FLUSH_BYTES) {
    flushViewer(viewer);
  } else {
    viewer.flushTimer = setTimeout(() => flushViewer(viewer), LOG_FLUSH_MS);
  }
}

/** Drop all state for a server (used when an agent enrolls with a new identity). */
export function teardownHostLogHub(serverId: string): void {
  const hub = hubs.get(serverId);
  if (!hub) return;
  if (hub.idleTimer) {
    clearTimeout(hub.idleTimer);
    hub.idleTimer = null;
  }
  for (const viewer of [...hub.viewers.values()]) {
    writeFrame(viewer, `event: logerror\ndata: ${JSON.stringify({ message: 'Server connection reset' })}\n\n`);
    writeFrame(viewer, `event: end\ndata: ${JSON.stringify({ error: 'Server connection reset' })}\n\n`);
    endViewer(viewer);
  }
  stopSession(serverId);
}
