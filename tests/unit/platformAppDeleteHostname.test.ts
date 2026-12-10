import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedEnqueue } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedEnqueue: vi.fn(async () => ({ id: 'job-1' })),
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
  enqueuePlatformJob: mockedEnqueue,
}));

vi.mock('../../api/lib/crypto.js', () => ({
  encryptSecret: (v: string) => `enc:${v}`,
  decryptSecret: (v: string) => String(v).replace(/^enc:/, ''),
}));

import { deletePlatformApp } from '../../api/services/platformAppService.js';
import { enqueuePlatformJob } from '../../api/services/platformJobs.js';

const queryMock = mockedQuery as Mock;

describe('deletePlatformApp hostname release', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('soft-deletes the app and purges its domain rows so the slug can be reinstalled', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'app-1',
          name: 'Umami',
          slug: 'umami',
          server_id: 'srv-1',
          organization_id: 'org-1',
          status: 'running',
          deploy_type: 'docker',
          rdns_hostname: '1-2-3-4.example.com',
          ipv4: '1.2.3.4',
          server_label: 'app-1',
        }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await deletePlatformApp('app-1', 'org-1', 'user-1');

    expect(enqueuePlatformJob).toHaveBeenCalledWith({
      serverId: 'srv-1',
      appId: 'app-1',
      action: 'app.delete',
      payload: { appId: 'app-1' },
    });

    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => /UPDATE platform_apps SET status = 'deleted'/.test(s))).toBe(true);
    expect(sqls.some((s) => /DELETE FROM platform_app_domains WHERE app_id = \$1/.test(s))).toBe(true);
    const deleteCall = queryMock.mock.calls.find(([sql]) => /DELETE FROM platform_app_domains/.test(String(sql)));
    expect(deleteCall?.[1]).toEqual(['app-1']);
  });
});
