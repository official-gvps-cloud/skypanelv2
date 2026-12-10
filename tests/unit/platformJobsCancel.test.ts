import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/platformBillingService.js', () => ({
  PlatformBillingService: {},
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(),
}));

import { cancelQueuedPlatformJobs, cancelQueuedPlatformDeployment, cancelQueuedPlatformJob } from '../../api/services/platformJobs.js';

const queryMock = mockedQuery as Mock;

describe('cancelQueuedPlatformJobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cancels only queued jobs and unwinds related deployments and apps', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [
          { id: 'job-1', server_id: 'srv-1', app_id: 'app-1', deployment_id: 'dep-1', action: 'app.deploy' },
          { id: 'job-2', server_id: 'srv-1', app_id: null, deployment_id: null, action: 'health' },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await cancelQueuedPlatformJobs({ reason: 'Cancelled by admin' });

    expect(result.cancelled).toBe(2);
    expect(result.byAction).toEqual({ 'app.deploy': 1, health: 1 });

    const jobSql = String(queryMock.mock.calls[0][0]);
    expect(jobSql).toMatch(/status = 'cancelled'/);
    expect(jobSql).toMatch(/WHERE status = 'queued'/);
    expect(jobSql).not.toMatch(/status = 'running'/);
    expect(queryMock.mock.calls[0][1]).toEqual([null, 'Cancelled by admin']);

    const deploySql = String(queryMock.mock.calls[1][0]);
    expect(deploySql).toMatch(/UPDATE platform_deployments/);
    expect(deploySql).toMatch(/d.status = 'queued'/);
    expect(queryMock.mock.calls[1][1]?.[0]).toEqual(['job-1', 'job-2']);

    const appSql = String(queryMock.mock.calls[2][0]);
    expect(appSql).toMatch(/UPDATE platform_apps/);
    expect(appSql).toMatch(/a.status = 'deploying'/);
    expect(appSql).toMatch(/j.status IN \('queued', 'running'\)/);
    expect(queryMock.mock.calls[2][1]?.[0]).toEqual(['app-1']);
  });

  it('scopes to a server and skips unwind when nothing was cancelled', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    const result = await cancelQueuedPlatformJobs({ serverId: 'srv-9' });

    expect(result).toEqual({ cancelled: 0, byAction: {}, jobs: [] });
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(queryMock.mock.calls[0][1]).toEqual(['srv-9', 'Cancelled by admin']);
  });

  it('does not unwind apps when cancelled jobs have no app_id', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{ id: 'job-3', server_id: 'srv-1', app_id: null, deployment_id: null, action: 'server.prune' }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const result = await cancelQueuedPlatformJobs();
    expect(result.cancelled).toBe(1);
    expect(queryMock).toHaveBeenCalledTimes(2);
    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE platform_apps'))).toBe(false);
    expect(sqls.some((s) => s.includes('UPDATE platform_deployments'))).toBe(true);
  });
});

describe('cancelQueuedPlatformJob (customer single-job cancel)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cancels an org-scoped queued job and unwinds its deployment', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{ id: 'job-1', server_id: 'srv-1', app_id: 'app-1', deployment_id: 'dep-1', action: 'app.deploy' }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const job = await cancelQueuedPlatformJob({ jobId: 'job-1', organizationId: 'org-1' });

    expect(job.id).toBe('job-1');
    const cancelSql = String(queryMock.mock.calls[0][0]);
    expect(cancelSql).toMatch(/UPDATE platform_jobs j/);
    expect(cancelSql).toMatch(/s\.organization_id = \$2/);
    expect(cancelSql).toMatch(/j\.status = 'queued'/);
    expect(queryMock.mock.calls[0][1]).toEqual(['job-1', 'org-1', 'Cancelled by user']);
    expect(String(queryMock.mock.calls[1][0])).toMatch(/UPDATE platform_deployments/);
    const appSql = String(queryMock.mock.calls[2][0]);
    expect(appSql).toMatch(/WHEN EXISTS \(/);
    expect(appSql).toMatch(/d\.status = 'succeeded'/);
    expect(appSql).toMatch(/THEN 'running'/);
    expect(appSql).toMatch(/ELSE 'failed'/);
  });

  it('returns 404 when the job does not exist or belongs to another org', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      cancelQueuedPlatformJob({ jobId: 'nope', organizationId: 'org-1' }),
    ).rejects.toMatchObject({ statusCode: 404, message: 'Job not found' });
  });

  it('returns 404 when another org owns the running job', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'running', org_id: 'org-other' }] });

    await expect(
      cancelQueuedPlatformJob({ jobId: 'job-1', organizationId: 'org-1' }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('returns 409 when the job already started', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'running', org_id: 'org-1' }] });

    await expect(
      cancelQueuedPlatformJob({ jobId: 'job-1', organizationId: 'org-1' }),
    ).rejects.toMatchObject({ statusCode: 409, message: 'Job already started and cannot be cancelled' });
  });

  it('returns 409 when the job is already terminal', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'succeeded', org_id: 'org-1' }] });

    await expect(
      cancelQueuedPlatformJob({ jobId: 'job-1', organizationId: 'org-1' }),
    ).rejects.toMatchObject({ statusCode: 409, message: 'Job is no longer queued' });
  });
});

describe('cancelQueuedPlatformDeployment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('finds the linked queued app.deploy job and cancels it', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ id: 'job-9' }] })
      .mockResolvedValueOnce({
        rows: [{ id: 'job-9', server_id: 'srv-1', app_id: 'app-1', deployment_id: 'dep-1', action: 'app.deploy' }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const job = await cancelQueuedPlatformDeployment({
      appId: 'app-1',
      deploymentId: 'dep-1',
      organizationId: 'org-1',
    });

    expect(job.id).toBe('job-9');
    const lookupSql = String(queryMock.mock.calls[0][0]);
    expect(lookupSql).toMatch(/j\.deployment_id = \$1/);
    expect(lookupSql).toMatch(/j\.action = 'app\.deploy'/);
    expect(lookupSql).toMatch(/s\.organization_id = \$3/);
  });

  it('returns 404 when no app.deploy job links the deployment to this app', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    await expect(
      cancelQueuedPlatformDeployment({
        appId: 'app-1',
        deploymentId: 'dep-x',
        organizationId: 'org-1',
      }),
    ).rejects.toMatchObject({ statusCode: 404, message: 'Deployment not found' });
  });
});
