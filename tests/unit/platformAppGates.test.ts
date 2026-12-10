import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: async (fn: any) => fn({ query: mockedQuery }),
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));

vi.mock('../../api/services/platformGithubService.js', () => ({
  mintInstallationToken: vi.fn(async () => 'ghs_test'),
}));

vi.mock('../../api/services/platformJobs.js', () => ({
  enqueuePlatformJob: vi.fn(async () => ({ id: 'job-1' })),
}));

vi.mock('../../api/lib/crypto.js', () => ({
  encryptSecret: (v: string) => `enc:${v}`,
  decryptSecret: (v: string) => String(v).replace(/^enc:/, ''),
}));

vi.mock('../../api/lib/rdnsHostname.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/lib/rdnsHostname.js')>();
  return {
    ...actual,
    resolveRdnsBaseDomain: vi.fn(async () => 'rev.example.com'),
  };
});

import { logActivity } from '../../api/services/activityLogger.js';
import {
  addCustomDomain,
  assertKindForDeployType,
  buildDeployPayload,
  createPlatformApp,
  PlatformAppError,
  setDomainOptions,
  verifyCustomDomain,
} from '../../api/services/platformAppService.js';
import { hostnamePointsAtServer } from '../../api/lib/platformDns.js';

vi.mock('../../api/lib/platformDns.js', () => ({
  hostnamePointsAtServer: vi.fn(),
}));

const queryMock = mockedQuery as Mock;
const dnsMock = hostnamePointsAtServer as unknown as Mock;

describe('deploy_type gates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows image, template, and git on docker servers', () => {
    expect(() => assertKindForDeployType('image', 'docker')).not.toThrow();
    expect(() => assertKindForDeployType('template', 'docker')).not.toThrow();
    expect(() => assertKindForDeployType('git', 'docker')).not.toThrow();
  });

  it('rejects every kind when deploy_type is not docker', () => {
    expect(() => assertKindForDeployType('image', 'nixpacks')).toThrow(PlatformAppError);
    expect(() => assertKindForDeployType('template', 'legacy')).toThrow(PlatformAppError);
    expect(() => assertKindForDeployType('git', 'legacy')).toThrow(PlatformAppError);
  });

  it('hashes n8n owner password and fills public URL at deploy', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'app-1',
          slug: 'n8n',
          kind: 'template',
          template_id: 'tmpl-n8n',
          env_enc: { N8N_OWNER_PASSWORD: 'enc:secret-pass', N8N_ENCRYPTION_KEY: 'enc:abc' },
          server_id: 'srv-1',
          organization_id: 'org-1',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          org_id: 'org-1',
        }],
      })
      .mockResolvedValueOnce({
        rows: [],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          organization_id: 'org-1',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          status: 'ready',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{ hostname: 'n8n.1-2-3-4.example.com', kind: 'platform', dns_status: 'verified', is_primary: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ compose_yaml: 'services:\n  n8n:\n    image: n8nio/n8n:latest\n', env_schema: [] }],
      });

    const { payload } = await buildDeployPayload('app-1', 'org-1');
    expect(payload.env?.N8N_HOST).toBe('n8n.1-2-3-4.example.com');
    expect(payload.env?.N8N_PROTOCOL).toBe('https');
    expect(payload.env?.WEBHOOK_URL).toBe('https://n8n.1-2-3-4.example.com/');
    expect(payload.env?.N8N_OWNER_EMAIL).toBe('admin@n8n.1-2-3-4.example.com');
    expect(payload.env?.N8N_INSTANCE_OWNER_PASSWORD_HASH).toMatch(/^\$2[aby]\$/);
    expect(payload.env?.N8N_INSTANCE_OWNER_MANAGED_BY_ENV).toBe('true');
    expect(payload.env?.N8N_OWNER_PASSWORD).toBeUndefined();
  });

  it('puts deploy_type on the agent job payload', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'app-1',
          slug: 'web',
          kind: 'image',
          image: 'nginx:latest',
          env_enc: {},
          server_id: 'srv-1',
          organization_id: 'org-1',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          org_id: 'org-1',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          organization_id: 'org-1',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          status: 'ready',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{ hostname: 'web.1-2-3-4.example.com', kind: 'platform', dns_status: 'verified' }],
      });

    const { payload } = await buildDeployPayload('app-1', 'org-1');
    expect(payload.deploy_type).toBe('docker');
    expect(payload.kind).toBe('image');
  });

  it('verifyCustomDomain rejects names that do not point at the server', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        id: 'dom-1',
        kind: 'custom',
        hostname: 'stolen.example.com',
        ipv4: '198.51.100.10',
        ipv6: '2600:3c00::1',
        rdns_hostname: '198-51-100-10.example.com',
        server_id: 'srv-1',
        app_id: 'app-1',
      }],
    });
    dnsMock.mockResolvedValueOnce({ ok: false, resolved: ['203.0.113.9'] });
    queryMock.mockResolvedValueOnce({ rows: [{ dns_check_count: 1 }] });

    await expect(verifyCustomDomain('dom-1', 'org-1')).rejects.toThrow(/does not resolve/);
  });

  it('verifyCustomDomain is 429 inside the 5-minute cooldown', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        id: 'dom-1',
        kind: 'custom',
        hostname: 'shop.example.com',
        ipv4: '198.51.100.10',
        ipv6: '2600:3c00::1',
        rdns_hostname: '198-51-100-10.example.com',
        server_id: 'srv-1',
        app_id: 'app-1',
        organization_id: 'org-1',
        dns_last_checked_at: new Date().toISOString(),
      }],
    });

    await expect(verifyCustomDomain('dom-1', 'org-1')).rejects.toMatchObject({
      statusCode: 429,
      message: expect.stringMatching(/Next DNS check/i),
    });
    expect(dnsMock).not.toHaveBeenCalled();
  });

  it('verifyCustomDomain deletes the row on the 10th DNS failure', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'dom-1',
          kind: 'custom',
          hostname: 'shop.example.com',
          ipv4: '198.51.100.10',
          ipv6: '2600:3c00::1',
          rdns_hostname: '198-51-100-10.example.com',
          server_id: 'srv-1',
          app_id: 'app-1',
          organization_id: 'org-1',
          created_by: 'user-1',
          dns_last_checked_at: null,
        }],
      });
    dnsMock.mockResolvedValueOnce({ ok: false, resolved: ['203.0.113.9'] });
    queryMock
      .mockResolvedValueOnce({ rows: [{ dns_check_count: 10 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(verifyCustomDomain('dom-1', 'org-1')).rejects.toThrow(/removed/);
    const sql = queryMock.mock.calls.map(([s]) => String(s));
    expect(sql.some((s) => /DELETE FROM platform_app_domains/i.test(s))).toBe(true);
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'platform.domain.removed',
      metadata: expect.objectContaining({ auto: true, reason: 'dns_check_exhausted' }),
    }));
  });

  it('verifyCustomDomain success does not delete and does not increment the failure count', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        id: 'dom-1',
        kind: 'custom',
        hostname: 'shop.example.com',
        ipv4: '198.51.100.10',
        ipv6: '2600:3c00::1',
        rdns_hostname: '198-51-100-10.example.com',
        server_id: 'srv-1',
        app_id: 'app-1',
        organization_id: 'org-1',
        dns_last_checked_at: null,
      }],
    });
    dnsMock.mockResolvedValueOnce({ ok: true, resolved: ['198.51.100.10'] });
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await verifyCustomDomain('dom-1', 'org-1');
    expect(result.verified).toBe(true);
    const sql = queryMock.mock.calls.map(([s]) => String(s));
    expect(sql.some((s) => /DELETE FROM platform_app_domains/i.test(s))).toBe(false);
    expect(sql.some((s) => /dns_check_count = dns_check_count \+ 1/i.test(s))).toBe(false);
  });

  it('addCustomDomain checks DNS immediately and a new row starts at count 0', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'app-1',
          server_id: 'srv-1',
          ipv4: '198.51.100.10',
          ipv6: '2600:3c00::1',
          rdns_hostname: '198-51-100-10.example.com',
          provider_instance_id: null,
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{
          id: 'dom-new',
          app_id: 'app-1',
          hostname: 'fresh.example.com',
          kind: 'custom',
          is_primary: false,
          ssl_status: 'pending',
          dns_status: 'pending',
          dns_check_count: 0,
          dns_last_checked_at: null,
        }],
      });
    dnsMock.mockResolvedValueOnce({ ok: false, resolved: [] });
    queryMock.mockResolvedValueOnce({ rows: [{ dns_check_count: 1 }] });

    const domain = await addCustomDomain({
      appId: 'app-1',
      organizationId: 'org-1',
      userId: 'user-1',
      hostname: 'fresh.example.com',
    });
    expect(domain.dns_status).toBe('error');
    const insertSql = String(queryMock.mock.calls.find(([s]) => /INSERT INTO platform_app_domains/i.test(String(s)))?.[0] || '');
    expect(insertSql).toMatch(/VALUES \(\$1, \$2, 'custom', false, 'pending', 'pending'\)/);
    expect(dnsMock).toHaveBeenCalled();
  });

  it('setDomainOptions rejects a newline username and does not persist', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        id: 'dom-1',
        hostname: 'app.example.com',
        app_id: 'app-1',
        server_id: 'srv-1',
      }],
    });

    await expect(setDomainOptions({
      domainId: 'dom-1',
      organizationId: 'org-1',
      userId: 'user-1',
      basicAuthUser: 'user\nreverse_proxy 127.0.0.1:9',
    })).rejects.toThrow(/letters, numbers/);

    const writes = queryMock.mock.calls.filter(([sql]) => /UPDATE|INSERT/i.test(String(sql)));
    expect(writes).toHaveLength(0);
  });

  it('omits unsafe basic auth from the agent deploy payload', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'app-1',
          slug: 'web',
          kind: 'image',
          image: 'nginx:latest',
          env_enc: {},
          server_id: 'srv-1',
          organization_id: 'org-1',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          org_id: 'org-1',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          organization_id: 'org-1',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          status: 'ready',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          hostname: 'web.1-2-3-4.example.com',
          kind: 'platform',
          dns_status: 'verified',
          basic_auth_user: 'admin\n}\nreverse_proxy 127.0.0.1:9',
          basic_auth_hash: '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
        }],
      });

    const { payload } = await buildDeployPayload('app-1', 'org-1');
    expect(payload.domains?.[0].basicAuthUser).toBeUndefined();
    expect(payload.domains?.[0].basicAuthHash).toBeUndefined();
  });
});

describe('createPlatformApp image source validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockResolvedValue({
      rows: [{
        id: 'srv-1',
        organization_id: 'org-1',
        deploy_type: 'docker',
        rdns_hostname: '1-2-3-4.example.com',
        status: 'ready',
      }],
    });
  });

  const baseInput = {
    organizationId: 'org-1',
    userId: 'user-1',
    serverId: 'srv-1',
    kind: 'image' as const,
    name: 'web',
    slug: 'web',
    image: 'nginx:latest',
  };

  it('rejects shell-metacharacter and whitespace image refs at create', async () => {
    await expect(createPlatformApp({ ...baseInput, image: 'nginx:latest; rm -rf /' }))
      .rejects.toThrow(PlatformAppError);
    await expect(createPlatformApp({ ...baseInput, image: 'nginx latest' }))
      .rejects.toThrow(/whitespace/i);
  });

  it('normalizes ports through the same rules as the update path', async () => {
    await expect(createPlatformApp({ ...baseInput, webPort: 99999 }))
      .rejects.toThrow(/between 1 and 65535/i);
    await expect(createPlatformApp({ ...baseInput, webService: 'bad service!' }))
      .rejects.toThrow(/invalid/i);
    await expect(createPlatformApp({ ...baseInput, extraPorts: [{ service: 'app', target: 8080 }] }))
      .rejects.toThrow(/duplicates the web service/i);
  });
});

