import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { hashPlatformToken } from '../../api/lib/platformTokens.js';

const { mockedQuery, mockedDisconnect } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedDisconnect: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/config/index.js', () => ({
  config: {
    CLIENT_URL: 'http://localhost:5173',
    APP_PLATFORM_TAG: 'gvpscloud-app-platform',
  },
}));

vi.mock('../../api/services/platformAgentBridge.js', () => ({
  disconnectAgent: (...args: unknown[]) => mockedDisconnect(...args),
}));

import agentRouter from '../../api/routes/platform/agent.js';

const TOKEN = 'enroll-plaintext-token';
const HASH = hashPlatformToken(TOKEN);

function app() {
  const server = express();
  server.use(express.json());
  server.use(agentRouter);
  return server;
}

function validCred(overrides: Record<string, unknown> = {}) {
  return {
    server_id: 'srv-1',
    enroll_token_hash: HASH,
    enroll_used_at: null,
    enroll_expires_at: new Date(Date.now() + 60_000).toISOString(),
    deploy_type: 'docker',
    status: 'provisioning',
    ...overrides,
  };
}

describe('App Platform agent enroll', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows re-enroll until the agent hello burns the token', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [validCred()] })
      .mockResolvedValueOnce({ rows: [{ server_id: 'srv-1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [validCred({ enroll_used_at: new Date().toISOString(), status: 'installing' })] })
      .mockResolvedValueOnce({ rows: [{ server_id: 'srv-1' }] })
      .mockResolvedValueOnce({ rows: [] });

    const first = await request(app())
      .post('/agent/enroll')
      .send({ serverId: 'srv-1', enrollToken: TOKEN });
    expect(first.status).toBe(200);
    expect(first.body.deviceToken).toBeTruthy();

    const rotateSql = String(mockedQuery.mock.calls[1][0]);
    expect(rotateSql).toMatch(/enroll_used_at = now/i);
    expect(rotateSql).not.toMatch(/enroll_token_hash = NULL/i);
    expect(mockedDisconnect).toHaveBeenCalledWith('srv-1', 'enroll-rotated');

    const second = await request(app())
      .post('/agent/enroll')
      .send({ serverId: 'srv-1', enrollToken: TOKEN });
    expect(second.status).toBe(200);
    expect(second.body.deviceToken).toBeTruthy();
  });

  it('rejects a burned token after agent hello nulls the hash', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [validCred({ enroll_token_hash: null, enroll_used_at: new Date().toISOString() })],
    });

    const res = await request(app())
      .post('/agent/enroll')
      .send({ serverId: 'srv-1', enrollToken: TOKEN });
    expect(res.status).toBe(401);
  });

  it('restarts the systemd unit on bootstrap so a reinstall picks up the new DEVICE_TOKEN', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [validCred({ status: 'installing' })],
    });
    const res = await request(app())
      .get('/agent/bootstrap.sh')
      .set('X-Platform-Enroll', TOKEN)
      .query({ serverId: 'srv-1' });
    expect(res.status).toBe(200);
    expect(res.text).toMatch(/\/etc\/systemd\/system\/gvpscloud-agent\.service/);
    expect(res.text).toMatch(/systemctl enable gvpscloud-agent/);
    expect(res.text).toMatch(/systemctl is-active --quiet gvpscloud-agent/);
    expect(res.text).toMatch(/systemd-run --no-block --collect --on-active=2s \/bin\/systemctl restart gvpscloud-agent/);
    expect(res.text).toMatch(/systemctl restart gvpscloud-agent/);
    expect(res.text).toMatch(/systemctl disable --now skypanel-agent/);
    expect(res.text.indexOf('systemctl restart gvpscloud-agent'))
      .toBeLessThan(res.text.indexOf('systemctl disable --now skypanel-agent'));
    expect(res.text).not.toMatch(/UNIT_NAME=/);
    expect(res.text).not.toMatch(/AGENT_UNIT_NAME=/);
    expect(res.text).not.toMatch(/systemctl enable --now/);
    expect(res.text).not.toMatch(/systemctl enable skypanel-agent/);
    expect(res.text).not.toMatch(/systemctl restart skypanel-agent/);
  });

  it('serves a hardcoded gvpscloud-agent unit Description', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [validCred({ status: 'installing' })],
    });
    const res = await request(app())
      .get('/agent/unit')
      .set('X-Platform-Enroll', TOKEN)
      .query({ serverId: 'srv-1' });
    expect(res.status).toBe(200);
    expect(res.text).toMatch(/^Description=gvpscloud-agent$/m);
    expect(res.text).not.toMatch(/__APP_PLATFORM_TAG__/);
    expect(res.text).not.toMatch(/SkyPanel App Platform agent/);
    expect(res.text).toMatch(/EnvironmentFile=-\/etc\/skypanel-agent\.env/);
    expect(res.text).toMatch(/ExecStart=\/usr\/bin\/node \/opt\/skypanel-agent\/agent\.mjs/);
    expect(res.text).toMatch(/^KillMode=process$/m);
  });

  it('does not accept an enroll token from the query string', async () => {
    const missing = await request(app())
      .post(`/agent/enroll?enrollToken=${TOKEN}`)
      .send({ serverId: 'srv-1' });
    expect(missing.status).toBe(400);

    const bootstrap = await request(app())
      .get(`/agent/bootstrap.sh?serverId=srv-1&enrollToken=${TOKEN}`);
    expect(bootstrap.status).toBe(401);
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('enroll and SSH source contracts', () => {
  it('burns the enroll hash on first-boot hello, not while a reinstall job is in flight', () => {
    const agentSrc = fs.readFileSync(path.join(process.cwd(), 'api/routes/platform/agent.ts'), 'utf8');
    const bridgeSrc = fs.readFileSync(path.join(process.cwd(), 'api/services/platformAgentBridge.ts'), 'utf8');
    expect(agentSrc).not.toMatch(/req\.query\.enrollToken/);
    expect(agentSrc).not.toMatch(/enroll_token_hash = NULL/);
    expect(bridgeSrc).toMatch(/enroll_token_hash = NULL/);
    expect(bridgeSrc).toMatch(/action IN \('agent\.reinstall', 'agent\.update'\)/);
    expect(bridgeSrc).toMatch(/if \(!reinstallInFlight\)/);
    expect(bridgeSrc).toMatch(/WHEN status = 'installing' AND NOT \$2::boolean THEN 'ready'/);
  });

  it('gates App Platform host SSH on platform_manage', () => {
    const ssh = fs.readFileSync(path.join(process.cwd(), 'api/services/sshBridge.ts'), 'utf8');
    const http = fs.readFileSync(path.join(process.cwd(), 'api/routes/sshHttp.ts'), 'utf8');
    expect(ssh).toMatch(/platformRow \? 'platform_manage' : 'vps_view'/);
    expect(ssh).not.toMatch(/platformRow \? 'platform_view'/);
    expect(http).toContain("platform_manage");
    expect(http).not.toMatch(/hasPlatformViewPermission/);
  });
});
