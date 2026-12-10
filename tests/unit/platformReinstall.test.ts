import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedConnected, mockedEnqueue, mockedSshConnect } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedConnected: vi.fn(),
  mockedEnqueue: vi.fn(),
  mockedSshConnect: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/config/index.js', () => ({
  config: {
    CLIENT_URL: 'https://panel.example.com',
  },
}));

vi.mock('../../api/services/platformAgentBridge.js', () => ({
  disconnectAgent: vi.fn(),
  isAgentConnected: (...args: unknown[]) => mockedConnected(...args),
}));

vi.mock('../../api/services/platformJobs.js', () => ({
  enqueuePlatformJob: (...args: unknown[]) => mockedEnqueue(...args),
}));

vi.mock('../../api/lib/crypto.js', () => ({
  encryptSecret: (v: string) => `enc:${v}`,
  decryptSecret: (v: string) => String(v).replace(/^enc:/, ''),
}));

vi.mock('../../api/lib/rescueKey.js', () => ({
  generateRescueKeypair: () => ({ publicKeyOpenSsh: 'ssh-ed25519 AAA', privateKeyPem: 'KEY' }),
  toSsh2PrivateKey: (pem: string) => pem,
}));

vi.mock('ssh2', () => {
  class Client {
    on(event: string, cb: (...args: any[]) => void) {
      if (event === 'ready') queueMicrotask(() => cb());
      return this;
    }
    exec(_cmd: string, cb: (err: Error | null, stream: any) => void) {
      const stream = {
        stderr: { on: () => stream },
        on(event: string, handler: (...args: any[]) => void) {
          if (event === 'close') queueMicrotask(() => handler(0));
          return stream;
        },
      };
      cb(null, stream);
    }
    end() {}
    connect(opts: unknown) {
      mockedSshConnect(opts);
    }
  }
  return { Client };
});

import { reinstallAgent } from '../../api/services/platformProvisionService.js';
import { PlatformAppError } from '../../api/services/platformAppService.js';

const queryMock = mockedQuery as Mock;

function serverRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'srv-1',
    organization_id: 'org-1',
    status: 'ready',
    provider_instance_id: '123',
    deploy_type: 'docker',
    ipv4: '203.0.113.10',
    ssh_private_key_enc: 'enc:KEY',
    ...overrides,
  };
}

describe('reinstallAgent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedEnqueue.mockResolvedValue({ id: 'job-1' });
    queryMock.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM platform_servers')) {
        return { rows: [serverRow()] };
      }
      return { rows: [] };
    });
  });

  it('queues agent.reinstall when the socket is live', async () => {
    mockedConnected.mockReturnValue(true);
    const result = await reinstallAgent('srv-1', 'org-1');
    expect(result.via).toBe('agent');
    expect(mockedEnqueue).toHaveBeenCalledWith(expect.objectContaining({
      serverId: 'srv-1',
      action: 'agent.reinstall',
    }));
    expect(mockedSshConnect).not.toHaveBeenCalled();
  });

  it('SSHs bootstrap when the agent socket is down', async () => {
    mockedConnected.mockReturnValue(false);
    const result = await reinstallAgent('srv-1', 'org-1');
    expect(result.via).toBe('ssh');
    expect(mockedEnqueue).not.toHaveBeenCalled();
    expect(mockedSshConnect).toHaveBeenCalledWith(expect.objectContaining({
      host: '203.0.113.10',
      username: 'root',
    }));
  });

  it('rolls installing back and throws when SSH cannot run', async () => {
    mockedConnected.mockReturnValue(false);
    queryMock.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM platform_servers')) {
        return { rows: [serverRow({ ipv4: null, ssh_private_key_enc: null })] };
      }
      return { rows: [] };
    });
    await expect(reinstallAgent('srv-1', 'org-1')).rejects.toMatchObject({
      statusCode: 503,
    } as Partial<PlatformAppError>);
    const rollback = queryMock.mock.calls.find(([sql]) => String(sql).includes("status = $2") && String(sql).includes("status = 'installing'"));
    expect(rollback).toBeTruthy();
  });
});
