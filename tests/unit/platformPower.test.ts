import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { mockedQuery, mockedBoot, mockedShutdown, mockedReboot } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedBoot: vi.fn(),
  mockedShutdown: vi.fn(),
  mockedReboot: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    bootLinodeInstance: (...args: unknown[]) => mockedBoot(...args),
    shutdownLinodeInstance: (...args: unknown[]) => mockedShutdown(...args),
    rebootLinodeInstance: (...args: unknown[]) => mockedReboot(...args),
  },
}));

import { PlatformAppError } from '../../api/services/platformAppService.js';
import {
  assertPlatformPowerAllowed,
  powerPlatformServer,
} from '../../api/services/platformPowerService.js';

const readyServer = {
  id: 'srv-1',
  organization_id: 'org-1',
  label: 'demo',
  status: 'ready',
  provider_instance_id: '123',
  vps_instance_id: 'vps-1',
};

describe('App Platform power gates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedQuery.mockResolvedValue({ rows: [] });
  });

  it('rejects suspended customer boot, installing, and missing provider', () => {
    expect(() => assertPlatformPowerAllowed({ ...readyServer, status: 'suspended' }, 'boot')).toThrow(PlatformAppError);
    expect(() => assertPlatformPowerAllowed({ ...readyServer, status: 'installing' }, 'shutdown')).toThrow(PlatformAppError);
    expect(() => assertPlatformPowerAllowed({ ...readyServer, provider_instance_id: null }, 'reboot')).toThrow(PlatformAppError);
    try {
      assertPlatformPowerAllowed({ ...readyServer, status: 'suspended' }, 'boot');
    } catch (err) {
      expect((err as PlatformAppError).statusCode).toBe(409);
    }
    try {
      assertPlatformPowerAllowed({ ...readyServer, status: 'installing' }, 'reboot');
    } catch (err) {
      expect((err as PlatformAppError).statusCode).toBe(409);
    }
    try {
      assertPlatformPowerAllowed({ ...readyServer, provider_instance_id: null }, 'boot');
    } catch (err) {
      expect((err as PlatformAppError).statusCode).toBe(409);
    }
  });

  it('writes stopped on shutdown and does not write ready on boot', async () => {
    await powerPlatformServer({ server: readyServer, action: 'shutdown', actorUserId: 'user-1' });
    expect(mockedShutdown).toHaveBeenCalledWith(123);
    const shutdownSql = String(mockedQuery.mock.calls[0][0]);
    expect(shutdownSql).toMatch(/status = 'stopped'/);
    expect(shutdownSql).toMatch(/platform_servers/);

    mockedQuery.mockClear();
    await powerPlatformServer({
      server: { ...readyServer, status: 'stopped' },
      action: 'boot',
      actorUserId: 'user-1',
    });
    expect(mockedBoot).toHaveBeenCalledWith(123);
    const bootSql = mockedQuery.mock.calls.map((call) => String(call[0])).join('\n');
    expect(bootSql).not.toMatch(/SET status = 'ready'/);
  });

  it('hello promotes stopped to ready and heartbeat leaves stopped alone', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformAgentBridge.ts'),
      'utf8',
    );
    const hello = src.slice(src.indexOf("msg.type === 'hello'"), src.indexOf("msg.type === 'heartbeat'"));
    expect(hello).toMatch(/WHEN status IN \('provisioning', 'degraded', 'stopped', 'booting', 'rebooting'\) THEN 'ready'/);
    const heartbeat = src.slice(src.indexOf("msg.type === 'heartbeat'"));
    expect(heartbeat).toMatch(/server\?\.status === 'stopped'/);
    expect(heartbeat).toMatch(/status NOT IN \('destroyed', 'suspended', 'stopped'\)/);
  });

  it('renewal boots only previously suspended servers', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformBillingService.ts'),
      'utf8',
    );
    expect(src).toMatch(/shouldBoot = row\.status === 'suspended' && Boolean\(row\.provider_instance_id\)/);
    expect(src).toMatch(
      /const nextStatus = planChanged && row\.provider_instance_id\s*\?\s*'migrating'\s*:\s*\(row\.status === 'suspended' \? 'ready' : row\.status\)/,
    );
  });
});
