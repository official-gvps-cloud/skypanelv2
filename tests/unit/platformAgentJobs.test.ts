import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/platformAppService.js', () => ({
  enqueueDomainTlsChecks: vi.fn().mockResolvedValue(undefined),
  enqueueDomainTlsCheckRetry: vi.fn().mockResolvedValue(undefined),
}));

import { applyAgentJobResult } from '../../api/services/platformAgentBridge.js';
import { enqueueDomainTlsCheckRetry } from '../../api/services/platformAppService.js';

const queryMock = mockedQuery as Mock;

describe('applyAgentJobResult', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockResolvedValue({ rows: [] });
  });

  it('marks the app running on deploy success even without an image digest', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{ action: 'app.deploy', app_id: 'app-1', deployment_id: 'dep-1' }],
    });

    await applyAgentJobResult('srv-1', {
      type: 'job.result',
      id: 'job-1',
      status: 'succeeded',
      digest: undefined,
      log: 'started',
    });

    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE platform_apps') && s.includes("'running'"))).toBe(true);
    expect(sqls.some((s) => s.includes('UPDATE platform_deployments') && s.includes("'succeeded'"))).toBe(true);
    const digestCall = queryMock.mock.calls.find((c) => String(c[0]).includes('image_digest'));
    expect(digestCall?.[1]?.[1]).toBeNull();
    expect(digestCall?.[1]?.[2]).toBe('started');
  });

  it('persists a redacted deploy log on failure alongside the error', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{ action: 'app.deploy', app_id: 'app-1', deployment_id: 'dep-1' }],
    });

    await applyAgentJobResult('srv-1', {
      type: 'job.result',
      id: 'job-fail',
      status: 'failed',
      error: 'compose up failed',
      log: 'Cloning https://x-access-token:ghs_secretvalue@github.com/org/repo.git\nERROR: failed',
    });

    const deployFail = queryMock.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE platform_deployments') && String(c[0]).includes("'failed'"),
    );
    expect(deployFail?.[1]?.[1]).toBe('compose up failed');
    expect(String(deployFail?.[1]?.[2])).toContain('://[redacted]@');
    expect(String(deployFail?.[1]?.[2])).not.toContain('ghs_secretvalue');
    const appFail = queryMock.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE platform_apps') && String(c[0]).includes("'failed'"),
    );
    expect(appFail).toBeTruthy();
  });

  it('does not fail the app when an app.logs job fails', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{ action: 'app.logs', app_id: 'app-1', deployment_id: null }],
    });

    await applyAgentJobResult('srv-1', {
      type: 'job.result',
      id: 'job-logs',
      status: 'failed',
      error: 'compose logs failed',
      log: 'permission denied',
    });

    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE platform_apps'))).toBe(false);
    expect(sqls.some((s) => s.includes('UPDATE platform_jobs') && s.includes('log_text'))).toBe(true);
  });

  it('does not fail the app when caddy.reload fails', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{ action: 'caddy.reload', app_id: 'app-1', deployment_id: null }],
    });

    await applyAgentJobResult('srv-1', {
      type: 'job.result',
      id: 'job-caddy',
      status: 'failed',
      error: 'caddy validate failed',
    });

    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE platform_apps'))).toBe(false);
  });

  it('requeues a failed TLS check once instead of sticking ssl_status on error', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        action: 'domain.tls_check',
        app_id: 'app-1',
        deployment_id: null,
        payload: { domainId: 'dom-1', hostname: 'app.example.com', tlsRetry: 0 },
      }],
    });

    await applyAgentJobResult('srv-1', {
      type: 'job.result',
      id: 'job-tls',
      status: 'failed',
      error: 'self-signed',
    });

    expect(enqueueDomainTlsCheckRetry).toHaveBeenCalledWith({
      serverId: 'srv-1',
      appId: 'app-1',
      domainId: 'dom-1',
      hostname: 'app.example.com',
    });
    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('ssl_status'))).toBe(false);
  });

  it('marks ssl_status error after the TLS retry is exhausted', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        action: 'domain.tls_check',
        app_id: 'app-1',
        deployment_id: null,
        payload: { domainId: 'dom-1', hostname: 'app.example.com', tlsRetry: 1 },
      }],
    });

    await applyAgentJobResult('srv-1', {
      type: 'job.result',
      id: 'job-tls-2',
      status: 'failed',
      error: 'self-signed',
    });

    expect(enqueueDomainTlsCheckRetry).not.toHaveBeenCalled();
    const sslCall = queryMock.mock.calls.find((c) => String(c[0]).includes('ssl_status'));
    expect(sslCall?.[1]?.[1]).toBe('error');
  });
});
