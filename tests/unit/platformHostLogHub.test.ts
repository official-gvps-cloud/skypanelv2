import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';

const bridgeState = vi.hoisted(() => ({
  listeners: new Map<string, (msg: Record<string, unknown>) => void>(),
  sentJobs: [] as Array<{ serverId: string; message: Record<string, unknown> }>,
  controlJobs: [] as Array<{ serverId: string; action: string; payload: Record<string, unknown> }>,
  sendSucceeds: true,
  versionCb: null as ((serverId: string, version: string) => void) | null,
}));

const db = vi.hoisted(() => ({ agentVersion: '1.8.0' }));

vi.mock('../../api/services/platformAgentBridge.js', () => ({
  registerStreamListener: (streamId: string, _serverId: string, cb: (msg: Record<string, unknown>) => void) => {
    bridgeState.listeners.set(streamId, cb);
  },
  unregisterStreamListener: (streamId: string) => {
    bridgeState.listeners.delete(streamId);
  },
  sendToAgent: (serverId: string, message: Record<string, unknown>) => {
    bridgeState.sentJobs.push({ serverId, message });
    return bridgeState.sendSucceeds;
  },
  sendControlJob: (serverId: string, action: string, payload: Record<string, unknown>) => {
    bridgeState.controlJobs.push({ serverId, action, payload });
    return true;
  },
  isAgentConnected: () => true,
  onAgentVersionReported: (cb: (serverId: string, version: string) => void) => {
    bridgeState.versionCb = cb;
    return () => { bridgeState.versionCb = null; };
  },
}));

vi.mock('../../api/lib/database.js', () => ({
  query: vi.fn(async () => ({ rows: [{ agent_version: db.agentVersion }] })),
}));

import {
  HOST_LOG_MAX_VIEWERS_PER_SERVER,
  hostLogHubViewerCount,
  subscribeHostLogs,
} from '../../api/services/platformHostLogHub.js';

type FakeRes = {
  writes: string[];
  writableEnded: boolean;
  destroyed: boolean;
};

function fakeRes(): { res: FakeRes; express: Response } {
  const state: FakeRes = { writes: [], writableEnded: false, destroyed: false };
  const express = {
    get writableEnded() { return state.writableEnded; },
    get destroyed() { return state.destroyed; },
    write: (text: string) => { state.writes.push(text); return true; },
    end: () => { state.writableEnded = true; },
    on: () => {},
    once: () => {},
  } as unknown as Response;
  return { res: state, express };
}

function fakeReq(): { handlers: Record<string, () => void>; express: Request } {
  const handlers: Record<string, () => void> = {};
  const express = {
    on: (ev: string, cb: () => void) => { handlers[ev] = cb; },
  } as unknown as Request;
  return { handlers, express };
}

function sentStreamJobs(serverId: string) {
  return bridgeState.sentJobs.filter((j) => j.serverId === serverId && j.message.action === 'server.logs.stream');
}

function deliver(streamId: string, msg: Record<string, unknown>) {
  const cb = bridgeState.listeners.get(streamId);
  if (!cb) throw new Error(`no listener for ${streamId}`);
  cb(msg);
}

function framesOf(res: FakeRes): string {
  return res.writes.join('');
}

describe('platformHostLogHub', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    bridgeState.listeners.clear();
    bridgeState.sentJobs.length = 0;
    bridgeState.controlJobs.length = 0;
    bridgeState.sendSucceeds = true;
    db.agentVersion = '1.8.0';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs ONE agent session for any number of viewers and fans chunks out', async () => {
    const serverId = 'hub-test-1';
    const a = fakeRes();
    const b = fakeRes();
    const reqA = fakeReq();
    const reqB = fakeReq();

    await subscribeHostLogs(serverId, reqA.express, a.express);
    await subscribeHostLogs(serverId, reqB.express, b.express);

    // One session start despite two viewers, merged sources, max replay tail.
    expect(sentStreamJobs(serverId)).toHaveLength(1);
    const payload = sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>;
    expect(payload.source).toBe('all');
    expect(payload.tail).toBe(1000);
    expect(typeof payload.epoch).toBe('number');

    // Both viewers learned the available sources before any data.
    expect(framesOf(a.res)).toContain('event: meta');
    expect(framesOf(a.res)).toContain('"all","agent","caddy","docker","firstboot"');
    expect(framesOf(b.res)).toContain('event: meta');

    // A tagged agent chunk reaches every viewer.
    const streamId = String(payload.streamId);
    deliver(streamId, { type: 'log.chunk', source: 'caddy', data: 'hello' });
    vi.advanceTimersByTime(100);
    expect(framesOf(a.res)).toContain('"data":"hello","source":"caddy"');
    expect(framesOf(b.res)).toContain('"data":"hello","source":"caddy"');

    expect(hostLogHubViewerCount(serverId)).toBe(2);
    expect(HOST_LOG_MAX_VIEWERS_PER_SERVER).toBe(6);
  });

  it('replays the history ring to late subscribers without a new agent session', async () => {
    const serverId = 'hub-test-2';
    const a = fakeRes();
    const b = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);
    const streamId = String((sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>).streamId);
    deliver(streamId, { type: 'log.chunk', source: 'agent', data: 'X1\n' });
    vi.advanceTimersByTime(100);

    await subscribeHostLogs(serverId, fakeReq().express, b.express);
    vi.advanceTimersByTime(100);

    expect(framesOf(b.res)).toContain('X1');
    expect(sentStreamJobs(serverId)).toHaveLength(1);
  });

  it('falls back to an agent-only session on pre-1.8.0 agents and tags chunks', async () => {
    db.agentVersion = '1.7.2';
    const serverId = 'hub-test-3';
    const a = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);

    const payload = sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>;
    expect(payload.source).toBe('agent');
    expect(framesOf(a.res)).toContain('"sources":["agent"]');

    // Untagged chunks from an agent-only session are tagged agent-side of
    // the hub so client filtering works uniformly.
    deliver(String(payload.streamId), { type: 'log.chunk', data: 'y' });
    vi.advanceTimersByTime(100);
    expect(framesOf(a.res)).toContain('"data":"y","source":"agent"');
  });

  it('treats a NULL agent version as not-yet-reported and starts agent-only', async () => {
    db.agentVersion = null;
    const serverId = 'hub-test-3b';
    const a = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);

    const payload = sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>;
    expect(payload.source).toBe('agent');
    expect(framesOf(a.res)).toContain('"sources":["agent"]');
  });

  it('promotes an agent-only session once a merged-capable version is reported', async () => {
    db.agentVersion = null;
    const serverId = 'hub-test-8';
    const a = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);
    const streamId = String((sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>).streamId);

    // Hello/heartbeat commits the version, then the bridge fires the hook.
    db.agentVersion = '1.8.0';
    bridgeState.versionCb?.(serverId, '1.8.0');

    // Viewer ended non-terminally; the agent-only session is stopped.
    const out = framesOf(a.res);
    expect(out).toContain('event: logerror');
    expect(out).toContain('Log session restarting');
    expect(out).toContain('event: end');
    expect(a.res.writableEnded).toBe(true);
    const stop = bridgeState.controlJobs.find((j) => j.action === 'server.logs.stop');
    expect(stop?.payload).toEqual({ streamId });
    expect(hostLogHubViewerCount(serverId)).toBe(0);

    // The client wrapper reconnects; the fresh subscribe starts merged.
    const b = fakeRes();
    await subscribeHostLogs(serverId, fakeReq().express, b.express);
    expect(sentStreamJobs(serverId)).toHaveLength(2);
    const merged = sentStreamJobs(serverId)[1].message.payload as Record<string, unknown>;
    expect(merged.source).toBe('all');
    expect(framesOf(b.res)).toContain('"all","agent","caddy","docker","firstboot"');
  });

  it('ignores version reports below the merged threshold', async () => {
    db.agentVersion = null;
    const serverId = 'hub-test-9';
    const a = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);

    bridgeState.versionCb?.(serverId, '1.7.2');

    expect(a.res.writableEnded).toBe(false);
    expect(bridgeState.controlJobs.filter((j) => j.action === 'server.logs.stop')).toHaveLength(0);
    expect(sentStreamJobs(serverId)).toHaveLength(1);
  });

  it('rejects the subscribe when the agent cannot take the start job', async () => {
    const serverId = 'hub-test-4';
    bridgeState.sendSucceeds = false;
    const a = fakeRes();

    await expect(subscribeHostLogs(serverId, fakeReq().express, a.express)).rejects.toThrow('Agent is offline');
    // The dead listener must not linger.
    expect(bridgeState.listeners.size).toBe(0);
  });

  it('ends viewers with a logerror when the session job fails, then restarts on next subscribe', async () => {
    const serverId = 'hub-test-5';
    const a = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);
    const streamId = String((sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>).streamId);
    deliver(streamId, { type: 'job.result', status: 'failed', error: 'boom' });

    const out = framesOf(a.res);
    expect(out).toContain('event: logerror');
    expect(out).toContain('boom');
    expect(out).toContain('event: end');
    expect(a.res.writableEnded).toBe(true);
    expect(bridgeState.listeners.has(streamId)).toBe(false);

    // Next viewer gets a fresh session (client backoff paces the retry).
    const b = fakeRes();
    await subscribeHostLogs(serverId, fakeReq().express, b.express);
    expect(sentStreamJobs(serverId)).toHaveLength(2);
  });

  it('stops the agent session after the idle grace once the last viewer leaves', async () => {
    const serverId = 'hub-test-6';
    const viewer = fakeRes();
    const req = fakeReq();

    await subscribeHostLogs(serverId, req.express, viewer.express);
    const streamId = String((sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>).streamId);

    // Viewer disconnects (tab close/navigation).
    req.handlers.close();
    expect(hostLogHubViewerCount(serverId)).toBe(0);

    // Session must survive short gaps (tab navigation)…
    vi.advanceTimersByTime(30_000);
    expect(bridgeState.controlJobs.filter((j) => j.action === 'server.logs.stop')).toHaveLength(0);

    // …and stop after the full grace.
    vi.advanceTimersByTime(30_000);
    const stop = bridgeState.controlJobs.find((j) => j.action === 'server.logs.stop');
    expect(stop?.payload).toEqual({ streamId });

    // A later viewer starts a fresh session.
    const b = fakeRes();
    await subscribeHostLogs(serverId, fakeReq().express, b.express);
    expect(sentStreamJobs(serverId)).toHaveLength(2);
  });

  it('ends viewers cleanly when the agent session stream ends', async () => {
    const serverId = 'hub-test-7';
    const a = fakeRes();

    await subscribeHostLogs(serverId, fakeReq().express, a.express);
    const streamId = String((sentStreamJobs(serverId)[0].message.payload as Record<string, unknown>).streamId);
    deliver(streamId, { type: 'log.end', error: 'Agent connection lost' });

    expect(framesOf(a.res)).toContain('event: end');
    expect(a.res.writableEnded).toBe(true);
    expect(hostLogHubViewerCount(serverId)).toBe(0);
  });
});
