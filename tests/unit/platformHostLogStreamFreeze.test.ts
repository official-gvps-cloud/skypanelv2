import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('../../api/lib/database.js', () => ({
  query: vi.fn(),
}));

import { registerStreamListener, disconnectAgent } from '../../api/services/platformAgentBridge.js';

function read(rel: string) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

describe('host logs: switching source or tail never touches the connection', () => {
  it('keeps a single SSE connection and filters client-side in the host logs tab', () => {
    const tab = read('src/pages/app-platform/AppServerLogsTab.tsx');
    // One stream per mounted page — no per-click connect, no debounce needed.
    expect(tab).not.toMatch(/LOG_STREAM_CONNECT_DEBOUNCE_MS/);
    expect(tab).not.toMatch(/connectSource/);
    expect(tab).not.toMatch(/connectTail/);
    expect(tab).not.toMatch(/setStatus\("Switching…"\)/);
    expect(tab).toMatch(/openPlatformLogStream/);
    // The stream URL carries no source/tail — selection is a pure filter.
    expect(tab).toMatch(/\/logs\/stream`/);
    expect(tab).not.toMatch(/logs\/stream\?/);
    // Tagged merged entries + derived per-source view.
    expect(tab).toMatch(/useMergedLogLines/);
    expect(tab).toMatch(/\.filter\(\(entry\) => entry\.source === source\)/);
    // No "All" merged view — per-source tabs only, filtering the merged transport.
    expect(tab).not.toMatch(/tagLines/);
    expect(tab).not.toMatch(/\{ id: "all"/);
    expect(tab).toMatch(/const TAIL_SIZES = \[25, 50, 100\]/);
    expect(tab).toMatch(/useState<HostLogSource>\("agent"\)/);
    // Bounded reconnect UX.
    expect(tab).toMatch(/onGiveUp/);
    expect(tab).toMatch(/reopen\(\)/);
  });

  it('debounces app compose log tail changes (per-app stream unchanged)', () => {
    const tab = read('src/pages/app-platform/appdetail/AppLogsTab.tsx');
    expect(tab).toMatch(/LOG_STREAM_CONNECT_DEBOUNCE_MS = 250/);
    expect(tab).toMatch(/connectTail/);
    expect(tab).toMatch(/logs\/stream\?tail=\$\{connectTail\}/);
  });

  it('bounds the stream wrapper: connect watchdog, single reconnect authority, give-up', () => {
    const wrapper = read('src/lib/platformLogStream.ts');
    // A request that never opens must be closed, not left pending forever.
    expect(wrapper).toMatch(/export const CONNECT_TIMEOUT_MS = 4000/);
    expect(wrapper).toMatch(/MAX_RECONNECT_ATTEMPTS = 5/);
    // On error the EventSource is closed before the browser's native retry
    // can race the wrapper's own backoff loop.
    expect(wrapper).toMatch(/next\.onerror = \(\) => \{[\s\S]*?closeSource\(\);\s*\n\s*scheduleReconnect\(\);/);
    // Backoff, not a fixed retry.
    expect(wrapper).toMatch(/RECONNECT_BASE_MS/);
    expect(wrapper).toMatch(/RECONNECT_MAX_MS/);
  });
});

describe('host logs: panel hub owns one agent session and fans out to viewers', () => {
  it('mints the epoch before the hub start path first awaits', () => {
    const hub = read('api/services/platformHostLogHub.ts');
    expect(hub).toMatch(/let hostLogSessionEpoch = Date\.now\(\)/);
    const epochAt = hub.indexOf('const epoch = ++hostLogSessionEpoch');
    const versionAt = hub.indexOf('await agentSupportsMerged', epochAt);
    expect(epochAt).toBeGreaterThan(-1);
    expect(versionAt).toBeGreaterThan(epochAt);
    expect(hub).toMatch(/payload: \{ source, streamId, tail: HOST_LOG_SESSION_TAIL, epoch \}/);
  });

  it('caps viewers per server and stops the agent session when idle', () => {
    const hub = read('api/services/platformHostLogHub.ts');
    const servers = read('api/routes/platform/servers.ts');
    // Viewer SSEs are cheap subscribers; the cap is per server across all
    // browsers and must not collide between two people watching one server.
    expect(hub).toMatch(/export const HOST_LOG_MAX_VIEWERS_PER_SERVER = 6/);
    expect(servers).toMatch(/hostLogHubViewerCount\(server\.id\) >= HOST_LOG_MAX_VIEWERS_PER_SERVER/);
    // The agent session is started once and stopped only after a grace
    // period with zero viewers — tab navigation must not bounce it.
    expect(hub).toMatch(/HOST_LOG_IDLE_STOP_MS/);
    expect(hub).toMatch(/scheduleIdleStop/);
    expect(hub).toMatch(/sendControlJob\(serverId, 'server\.logs\.stop', \{ streamId: session\.streamId \}\)/);
  });

  it('streams merged sources on agents that support it and falls back to agent-only', () => {
    const hub = read('api/services/platformHostLogHub.ts');
    expect(hub).toMatch(/MERGED_SOURCES_MIN_VERSION/);
    expect(hub).toMatch(/agentSupportsMerged/);
    // Viewers learn which sources exist before any data, so old agents get
    // honest empty states instead of silent tabs.
    expect(hub).toMatch(/event: meta/);
  });

  it('keeps every SSE write behind destroyed checks with an error listener in the hub', () => {
    const hub = read('api/services/platformHostLogHub.ts');
    expect(hub).toMatch(/res\.on\('error', \(\) => cleanup\(\)\)/);
    expect(hub).toMatch(/req\.on\('aborted'/);
    expect(hub).toMatch(/req\.on\('close'/);
    // Coalesced writes + slow-client drain handling keep bursts off the loop.
    expect(hub).toMatch(/LOG_FLUSH_MS/);
    expect(hub).toMatch(/res\.once\('drain'/);
    expect(hub).toMatch(/LOG_SLOW_CLIENT_MS/);
    expect(hub).toMatch(/res\.writableEnded \|\| res\.destroyed/);
  });

  it('serves full host-log downloads through the server.logs.get job', () => {
    const servers = read('api/routes/platform/servers.ts');
    expect(servers).toMatch(/logs\/download/);
    expect(servers).toMatch(/'server\.logs\.get'/);
  });
});

describe('host logs: agent session manager (unchanged by the hub rebuild)', () => {
  it('runs one host-log session at a time and hard-kills the previous one', () => {
    const agent = read('agent/src/index.ts');
    expect(agent).toMatch(/let hostLogSession = null/);
    expect(agent).toMatch(/function endHostLogSession/);
    expect(agent).toMatch(/\{ type: 'log\.end', streamId: hostLogSession\.streamId, superseded: true \}/);
    expect(agent).toMatch(/SIGKILL/);
    expect(agent).toMatch(/HOST_LOG_FLUSH_MS/);
    expect(agent).toMatch(/bufferedAmount/);
    expect(agent).toMatch(/child\.stdout\.pause\(\)/);
    expect(agent).toMatch(/child\.stdout\.resume\(\)/);
  });

  it('kills stream children on SIGTERM so journalctl does not outlive the unit', () => {
    const agent = read('agent/src/index.ts');
    expect(agent).toMatch(/function shutdownStreams/);
    expect(agent).toMatch(/process\.on\('SIGTERM'/);
    expect(agent).toMatch(/process\.on\('SIGINT'/);
  });

  it('rejects stale host-log starts via epoch instead of killing the live stream', () => {
    const agent = read('agent/src/index.ts');
    expect(agent).toMatch(/let lastHostLogEpoch = 0/);
    expect(agent).toMatch(/epoch && epoch <= lastHostLogEpoch/);
    expect(agent).toMatch(/if \(epoch\) lastHostLogEpoch = epoch/);
    expect(agent).toMatch(/\{ type: 'log\.end', streamId, superseded: true \}/);
  });
});

describe('per-app and deploy streams (shared plumbing, unchanged behavior)', () => {
  it('routes app stream-stop jobs through sendControlJob so acks skip the job pipeline', () => {
    const bridge = read('api/services/platformAgentBridge.ts');
    const apps = read('api/routes/platform/apps.ts');

    expect(bridge).toMatch(/export function sendControlJob/);
    expect(bridge).toMatch(/controlJobAcks\.delete\(streamMsg\.id\)/);
    expect(apps).toMatch(/sendControlJob\(app\.server_id, 'app\.logs\.stop', \{ streamId \}\)/);
  });

  it('guards every SSE write with a destroyed check and an error listener', () => {
    // A client that severs the connection mid-switch leaves res.destroyed
    // true well before writableEnded flips (that only happens once we call
    // res.end() ourselves) — writing anyway throws asynchronously with no
    // listener, which crashes the whole process.
    for (const rel of [
      'api/services/platformHostLogHub.ts',
      'api/routes/platform/apps.ts',
      'api/routes/platform/deployments.ts',
    ]) {
      const src = read(rel);
      expect(src).toMatch(/res\.on\('error', \(\) => cleanup\(\)\)/);
      expect(src).toMatch(/res\.writableEnded \|\| res\.destroyed/);
      expect(src).toMatch(/!res\.writableEnded && !res\.destroyed/);
    }
  });
});

describe('platform agent stream listener isolation', () => {
  it('does not crash when a stream listener throws (simulated write to an already-destroyed SSE response)', () => {
    const throwing = vi.fn(() => {
      throw new Error('write after end');
    });
    registerStreamListener('freeze-test-stream-1', 'freeze-test-server-1', throwing);

    expect(() => disconnectAgent('freeze-test-server-1')).not.toThrow();
    expect(throwing).toHaveBeenCalled();
  });

  it('keeps notifying other streams on the same server after one listener throws', () => {
    const throwing = vi.fn(() => {
      throw new Error('write after end');
    });
    const healthy = vi.fn();
    registerStreamListener('freeze-test-stream-2', 'freeze-test-server-2', throwing);
    registerStreamListener('freeze-test-stream-3', 'freeze-test-server-2', healthy);

    disconnectAgent('freeze-test-server-2');

    expect(healthy).toHaveBeenCalled();
  });
});
