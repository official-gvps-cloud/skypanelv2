import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { mockedQuery, mockedConnected, mockedRestart, mockedLog } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedConnected: vi.fn(),
  mockedRestart: vi.fn(),
  mockedLog: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/platformAgentBridge.js', () => ({
  isAgentConnected: (...args: unknown[]) => mockedConnected(...args),
}));

vi.mock('../../api/services/platformProvisionService.js', () => ({
  restartAgentUnit: (...args: unknown[]) => mockedRestart(...args),
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: (...args: unknown[]) => mockedLog(...args),
}));

import {
  resetPlatformAgentWatchdogState,
  runPlatformAgentWatchdog,
} from '../../api/services/platformAgentWatchdog.js';

const queryMock = mockedQuery as Mock;

function staleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'srv-1',
    organization_id: 'org-1',
    label: 'gapp-test',
    created_by: 'user-1',
    last_heartbeat_at: '2026-08-16T01:00:00.000Z',
    ...overrides,
  };
}

describe('runPlatformAgentWatchdog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformAgentWatchdogState();
    mockedConnected.mockReturnValue(false);
    mockedRestart.mockResolvedValue(undefined);
    mockedLog.mockResolvedValue(undefined);
    queryMock.mockResolvedValue({ rows: [staleRow()] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('restarts a ready host with a stale heartbeat and no live socket', async () => {
    const result = await runPlatformAgentWatchdog();
    expect(result).toEqual({ considered: 1, restarted: 1, skipped: 0 });
    expect(mockedRestart).toHaveBeenCalledWith('srv-1');
    expect(mockedLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'platform.agent.restarted',
      entityId: 'srv-1',
    }));
  });

  it('skips a host that is already connected', async () => {
    mockedConnected.mockReturnValue(true);
    const result = await runPlatformAgentWatchdog();
    expect(result.skipped).toBe(1);
    expect(mockedRestart).not.toHaveBeenCalled();
  });

  it('cools down then stops after two attempts on the same heartbeat', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-16T03:00:00Z'));
    await runPlatformAgentWatchdog();
    expect(mockedRestart).toHaveBeenCalledTimes(1);

    const cooled = await runPlatformAgentWatchdog();
    expect(cooled.skipped).toBe(1);
    expect(mockedRestart).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date('2026-08-16T03:16:00Z'));
    await runPlatformAgentWatchdog();
    expect(mockedRestart).toHaveBeenCalledTimes(2);
    expect(queryMock.mock.calls.some(([sql]) => String(sql).includes('agent_error'))).toBe(true);

    vi.setSystemTime(new Date('2026-08-16T03:32:00Z'));
    const stopped = await runPlatformAgentWatchdog();
    expect(stopped.skipped).toBe(1);
    expect(mockedRestart).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('retries after last_heartbeat_at moves', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-16T03:00:00Z'));
    await runPlatformAgentWatchdog();
    queryMock.mockResolvedValue({
      rows: [staleRow({ last_heartbeat_at: '2026-08-16T03:20:00.000Z' })],
    });
    vi.setSystemTime(new Date('2026-08-16T03:16:00Z'));
    await runPlatformAgentWatchdog();
    expect(mockedRestart).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('does not SSH while an agent reinstall job is selected out by SQL', async () => {
    queryMock.mockResolvedValue({ rows: [] });
    const result = await runPlatformAgentWatchdog();
    expect(result.considered).toBe(0);
    expect(mockedRestart).not.toHaveBeenCalled();
    expect(String(queryMock.mock.calls[0][0])).toMatch(/agent\.reinstall/);
    expect(String(queryMock.mock.calls[0][0])).toMatch(/interval '2 minutes'/);
  });
});

describe('agent watchdog wiring', () => {
  it('restarts the systemd unit over SSH without rotating enroll', () => {
    const provision = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
      'utf8',
    );
    const server = fs.readFileSync(
      path.join(process.cwd(), 'api/server.ts'),
      'utf8',
    );
    const overview = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppServerOverviewTab.tsx'),
      'utf8',
    );
    const hook = fs.readFileSync(
      path.join(process.cwd(), 'src/hooks/usePlatform.ts'),
      'utf8',
    );
    expect(provision).toMatch(/AGENT_RESTART_COMMAND/);
    expect(provision).toMatch(/systemctl reset-failed gvpscloud-agent\.service/);
    expect(provision).toMatch(/systemctl restart gvpscloud-agent\.service \|\| systemctl restart skypanel-agent\.service/);
    expect(provision).toMatch(/export async function restartAgentUnit/);
    expect(server).toMatch(/runPlatformAgentWatchdog/);
    expect(server).toMatch(/AGENT_WATCHDOG_INTERVAL_MS/);
    expect(overview).toMatch(/The agent reports every 15 seconds/);
    expect(overview).toMatch(/Reinstall agent/);
    expect(hook).toMatch(/isAgentOfflinePoll/);
  });
});
