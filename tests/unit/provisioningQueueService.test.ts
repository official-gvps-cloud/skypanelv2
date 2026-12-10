import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockLogActivity = vi.fn();
const mockDispatch = vi.fn();

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: (...args: unknown[]) => mockLogActivity(...args),
}));

vi.mock('../../api/services/provisioningHandlers.js', () => ({
  dispatchProvisioningJob: (...args: unknown[]) => mockDispatch(...args),
  ProvisioningBillingError: class ProvisioningBillingError extends Error {},
}));

const {
  enqueueProvisioningJob,
  processProvisioningJobById,
  processPendingProvisioningJobs,
  retryProvisioningJob,
  retryAllFailedProvisioningJobs,
  listProvisioningJobs,
  computeProvisioningBackoffMs,
} = await import('../../api/services/provisioningQueueService.js');

function jobRow(overrides: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id: 'job-1',
    organization_id: 'org-1',
    provider: 'linode',
    action: 'terminate',
    target_type: 'vps_instance',
    target_id: 'vps-1',
    payload: { vpsInstanceId: 'vps-1', userId: 'user-1' },
    status: 'pending',
    attempts: 0,
    max_attempts: 3,
    last_error: null,
    run_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

type QueryResult = { rows: any[]; rowCount?: number };

/**
 * Route SQL statements by shape so each test only describes the rows it cares
 * about. Anything unhandled returns an empty result set.
 */
let sqlHandler: (text: string, params: unknown[]) => QueryResult;

beforeEach(() => {
  mockQuery.mockReset();
  mockLogActivity.mockReset();
  mockDispatch.mockReset();
  mockLogActivity.mockResolvedValue(undefined);
  sqlHandler = () => ({ rows: [] });
  mockQuery.mockImplementation((text: string, params?: unknown[]) =>
    Promise.resolve(sqlHandler(text, params ?? [])),
  );
});

describe('enqueueProvisioningJob', () => {
  it('inserts a pending job with defaults and logs the enqueue', async () => {
    const inserted = jobRow({ action: 'create', target_id: null });
    sqlHandler = (text, params) => {
      if (text.includes('INSERT INTO provisioning_jobs')) {
        expect(params[0]).toBe('org-1');
        expect(params[1]).toBe('linode');
        expect(params[2]).toBe('create');
        expect(params[3]).toBe('vps_instance');
        expect(params[4]).toBeNull();
        expect(JSON.parse(params[5] as string)).toEqual({ label: 'web-1' });
        expect(params[6]).toBe(3); // default max_attempts
        return { rows: [inserted] };
      }
      return { rows: [] };
    };

    const job = await enqueueProvisioningJob({
      organizationId: 'org-1',
      provider: 'linode',
      action: 'create',
      targetType: 'vps_instance',
      payload: { label: 'web-1' },
      userId: 'user-1',
    });

    expect(job.id).toBe('job-1');
    expect(job.status).toBe('pending');
    expect(mockLogActivity).toHaveBeenCalledTimes(1);
    const activity = mockLogActivity.mock.calls[0][0] as any;
    expect(activity.eventType).toBe('provisioning.enqueued');
    expect(activity.organizationId).toBe('org-1');
    expect(activity.metadata.provider).toBe('linode');
    expect(activity.metadata.action).toBe('create');
  });

  it('strips plaintext secrets from the stored payload and keeps password_enc', async () => {
    sqlHandler = (_text, params) => {
      if (_text.includes('INSERT INTO provisioning_jobs')) {
        expect(JSON.parse(params[5] as string)).toEqual({
          label: 'web-1',
          configuration: { auth: { password_enc: 'enc-blob' } },
        });
        return { rows: [jobRow({ action: 'create', target_id: null })] };
      }
      return { rows: [] };
    };

    await enqueueProvisioningJob({
      organizationId: 'org-1',
      provider: 'linode',
      action: 'create',
      targetType: 'vps_instance',
      payload: {
        label: 'web-1',
        root_pass: 'SuperSecret#1',
        password: 'also-secret',
        configuration: { auth: { password_enc: 'enc-blob', password: 'nope' } },
      },
    });
  });

  it('honors a custom maxAttempts', async () => {
    sqlHandler = (text, params) => {
      if (text.includes('INSERT INTO provisioning_jobs')) {
        expect(params[6]).toBe(7);
        return { rows: [jobRow({ max_attempts: 7 })] };
      }
      return { rows: [] };
    };

    const job = await enqueueProvisioningJob({
      organizationId: 'org-1',
      provider: 'enhance',
      action: 'suspend',
      targetType: 'hosting_subscription',
      targetId: 'sub-1',
      maxAttempts: 7,
    });
    expect(job.max_attempts).toBe(7);
  });
});

describe('processProvisioningJobById', () => {
  it('claims a pending job, dispatches it, and marks it succeeded', async () => {
    const running = jobRow({ status: 'running', attempts: 1 });
    const succeeded = jobRow({ status: 'succeeded', attempts: 1 });
    sqlHandler = (text) => {
      if (text.includes("SET status = 'running'") && text.includes('WHERE id = $1')) {
        return { rows: [running] };
      }
      if (text.includes("SET status = 'succeeded'")) {
        return { rows: [succeeded] };
      }
      return { rows: [] };
    };
    mockDispatch.mockResolvedValue({ deleted: true });

    const { job, result } = await processProvisioningJobById('job-1');

    expect(job.status).toBe('succeeded');
    expect(result).toEqual({ deleted: true });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect((mockDispatch.mock.calls[0][0] as any).id).toBe('job-1');
  });

  it('marks the job failed immediately in inline mode and rethrows', async () => {
    const running = jobRow({ status: 'running', attempts: 1 });
    const failed = jobRow({ status: 'failed', attempts: 1, last_error: 'boom' });
    const updates: string[] = [];
    sqlHandler = (text, params) => {
      if (text.includes("SET status = 'running'")) return { rows: [running] };
      if (text.includes("SET status = 'failed'")) {
        updates.push(text);
        expect(params[1]).toBe('boom');
        return { rows: [failed] };
      }
      return { rows: [] };
    };
    mockDispatch.mockRejectedValue(new Error('boom'));

    await expect(processProvisioningJobById('job-1')).rejects.toThrow('boom');
    expect(updates).toHaveLength(1);
    // Final failure is activity-logged for the audit trail.
    const failedLog = mockLogActivity.mock.calls.find(
      (call) => (call[0] as any).eventType === 'provisioning.failed',
    );
    expect(failedLog).toBeTruthy();
  });

  it('reschedules with backoff in worker mode while attempts remain', async () => {
    const running = jobRow({ status: 'running', attempts: 1, max_attempts: 3 });
    let rescheduledRunAt: string | null = null;
    sqlHandler = (text, params) => {
      if (text.includes("SET status = 'running'")) return { rows: [running] };
      if (text.includes("SET status = 'pending'") && text.includes('run_at')) {
        rescheduledRunAt = String(params[2]);
        return { rows: [] };
      }
      return { rows: [] };
    };
    mockDispatch.mockRejectedValue(new Error('transient'));

    const before = Date.now();
    await expect(
      processProvisioningJobById('job-1', { rescheduleOnFailure: true }),
    ).rejects.toThrow('transient');

    expect(rescheduledRunAt).not.toBeNull();
    expect(new Date(rescheduledRunAt as string).getTime()).toBeGreaterThan(before);
  });

  it('fails permanently in worker mode once attempts are exhausted', async () => {
    const running = jobRow({ status: 'running', attempts: 3, max_attempts: 3 });
    let markedFailed = false;
    sqlHandler = (text) => {
      if (text.includes("SET status = 'running'")) return { rows: [running] };
      if (text.includes("SET status = 'failed'")) {
        markedFailed = true;
        return { rows: [jobRow({ status: 'failed', attempts: 3 })] };
      }
      return { rows: [] };
    };
    mockDispatch.mockRejectedValue(new Error('still broken'));

    await expect(
      processProvisioningJobById('job-1', { rescheduleOnFailure: true }),
    ).rejects.toThrow('still broken');
    expect(markedFailed).toBe(true);
  });

  it('refuses to claim a job that is not pending', async () => {
    sqlHandler = (text) => {
      if (text.includes("SET status = 'running'")) return { rows: [] };
      if (text.includes('SELECT * FROM provisioning_jobs WHERE id = $1')) {
        return { rows: [jobRow({ status: 'succeeded' })] };
      }
      return { rows: [] };
    };

    await expect(processProvisioningJobById('job-1')).rejects.toThrow(/not claimable/);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('waits out a worker claim race and returns the persisted result', async () => {
    let selects = 0;
    sqlHandler = (text) => {
      if (text.includes("SET status = 'running'")) return { rows: [] }; // claim lost
      if (text.includes('SELECT * FROM provisioning_jobs WHERE id = $1')) {
        selects += 1;
        return {
          rows: [
            selects === 1
              ? jobRow({ status: 'running', attempts: 1 })
              : jobRow({ status: 'succeeded', attempts: 1, result: { deleted: true } }),
          ],
        };
      }
      return { rows: [] };
    };

    const { job, result } = await processProvisioningJobById('job-1');
    expect(job.status).toBe('succeeded');
    expect(result).toEqual({ deleted: true });
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('rethrows the stored error when the worker-claimed job fails', async () => {
    let selects = 0;
    sqlHandler = (text) => {
      if (text.includes("SET status = 'running'")) return { rows: [] };
      if (text.includes('SELECT * FROM provisioning_jobs WHERE id = $1')) {
        selects += 1;
        return {
          rows: [
            selects === 1
              ? jobRow({ status: 'running', attempts: 1 })
              : jobRow({ status: 'failed', attempts: 1, last_error: 'provider exploded' }),
          ],
        };
      }
      return { rows: [] };
    };

    await expect(processProvisioningJobById('job-1')).rejects.toThrow('provider exploded');
  });
});

describe('processPendingProvisioningJobs', () => {
  it('recovers stale runners, claims due jobs, and stops when none remain', async () => {
    const running = jobRow({ status: 'running', attempts: 1 });
    const statements: string[] = [];
    let claimCount = 0;
    sqlHandler = (text) => {
      statements.push(text);
      if (text.includes("SET status = 'pending', updated_at = NOW()") && text.includes("status = 'running'")) {
        return { rows: [] }; // stale-runner recovery sweep
      }
      if (text.includes('FOR UPDATE SKIP LOCKED')) {
        claimCount += 1;
        return claimCount === 1 ? { rows: [running] } : { rows: [] };
      }
      if (text.includes("SET status = 'succeeded'")) return { rows: [] };
      return { rows: [] };
    };
    mockDispatch.mockResolvedValue({ ok: true });

    const stats = await processPendingProvisioningJobs();

    expect(stats).toEqual({ claimed: 1, succeeded: 1, failed: 0, rescheduled: 0 });
    // First statement of every tick is the stale-runner recovery sweep.
    expect(statements[0]).toContain("status = 'running'");
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  });

  it('reschedules failed dispatches with backoff and continues the batch', async () => {
    const runningA = jobRow({ id: 'job-a', status: 'running', attempts: 1, max_attempts: 3 });
    const runningB = jobRow({ id: 'job-b', status: 'running', attempts: 5, max_attempts: 5 });
    let claimCount = 0;
    sqlHandler = (text) => {
      if (text.includes('FOR UPDATE SKIP LOCKED')) {
        claimCount += 1;
        if (claimCount === 1) return { rows: [runningA] };
        if (claimCount === 2) return { rows: [runningB] };
        return { rows: [] };
      }
      return { rows: [] };
    };
    mockDispatch.mockRejectedValue(new Error('provider down'));

    const stats = await processPendingProvisioningJobs();

    expect(stats.claimed).toBe(2);
    expect(stats.rescheduled).toBe(1); // job-a had attempts remaining
    expect(stats.failed).toBe(1); // job-b exhausted its attempts
    expect(stats.succeeded).toBe(0);
  });
});

describe('retryProvisioningJob', () => {
  it('resets a failed job to pending with a fresh attempt budget', async () => {
    const reset = jobRow({ status: 'pending', attempts: 0, last_error: null });
    sqlHandler = (text, params) => {
      if (text.includes("SET status = 'pending'") && text.includes("status = 'failed'")) {
        expect(params[0]).toBe('job-1');
        expect(text).toContain('attempts = 0');
        return { rows: [reset] };
      }
      return { rows: [] };
    };

    const job = await retryProvisioningJob('job-1', 'admin-1');
    expect(job.status).toBe('pending');
    const activity = mockLogActivity.mock.calls[0][0] as any;
    expect(activity.eventType).toBe('provisioning.retried');
    expect(activity.userId).toBe('admin-1');
  });

  it('rejects retrying a job that is not failed', async () => {
    sqlHandler = (text) => {
      if (text.includes("status = 'failed'") && text.includes('UPDATE')) return { rows: [] };
      if (text.includes('SELECT * FROM provisioning_jobs WHERE id = $1')) {
        return { rows: [jobRow({ status: 'running' })] };
      }
      return { rows: [] };
    };

    await expect(retryProvisioningJob('job-1')).rejects.toThrow(/Only failed/);
  });

  it('throws when the job does not exist', async () => {
    await expect(retryProvisioningJob('missing')).rejects.toThrow(/not found/);
  });
});

describe('retryAllFailedProvisioningJobs', () => {
  it('resets every failed job and reports the count', async () => {
    sqlHandler = (text) => {
      if (text.includes("SET status = 'pending'") && text.includes("WHERE status = 'failed'")) {
        return {
          rows: [
            { id: 'job-1', organization_id: 'org-1', provider: 'linode', action: 'terminate', target_type: 'vps_instance', target_id: 'vps-1' },
            { id: 'job-2', organization_id: 'org-2', provider: 'enhance', action: 'suspend', target_type: 'hosting_subscription', target_id: 'sub-1' },
          ],
          rowCount: 2,
        };
      }
      return { rows: [] };
    };

    const { count } = await retryAllFailedProvisioningJobs('admin-1');
    expect(count).toBe(2);
    const activity = mockLogActivity.mock.calls[0][0] as any;
    expect(activity.eventType).toBe('provisioning.retry_all');
    expect(activity.metadata.count).toBe(2);
  });

  it('logs nothing when there are no failed jobs', async () => {
    const { count } = await retryAllFailedProvisioningJobs('admin-1');
    expect(count).toBe(0);
    expect(mockLogActivity).not.toHaveBeenCalled();
  });
});

describe('listProvisioningJobs', () => {
  it('applies status/provider filters and returns the summary counts', async () => {
    const seen: Array<{ text: string; params: unknown[] }> = [];
    sqlHandler = (text, params) => {
      seen.push({ text, params: [...params] });
      if (text.includes('COUNT(*)::int AS total')) return { rows: [{ total: 1 }] };
      if (text.includes('GROUP BY status')) {
        return { rows: [{ status: 'failed', count: 2 }, { status: 'pending', count: 1 }] };
      }
      if (text.includes('SELECT * FROM provisioning_jobs')) {
        return { rows: [jobRow({ status: 'failed' })] };
      }
      return { rows: [] };
    };

    const result = await listProvisioningJobs({ status: 'failed', provider: 'linode' });

    expect(result.total).toBe(1);
    expect(result.jobs).toHaveLength(1);
    expect(result.summary).toEqual({ pending: 1, running: 0, succeeded: 0, failed: 2 });

    const countCall = seen.find((s) => s.text.includes('COUNT(*)'));
    expect(countCall?.text).toContain('status = $1');
    expect(countCall?.text).toContain('provider = $2');
    expect(countCall?.params).toEqual(['failed', 'linode']);
  });

  it('clamps limit and offset to sane bounds', async () => {
    const seen: Array<{ text: string; params: unknown[] }> = [];
    sqlHandler = (text, params) => {
      seen.push({ text, params });
      if (text.includes('COUNT(*)')) return { rows: [{ total: 0 }] };
      return { rows: [] };
    };

    await listProvisioningJobs({ limit: 9999, offset: -5 });
    const listCall = seen.find((s) => s.text.includes('ORDER BY created_at DESC'));
    expect(listCall?.params).toEqual([200, 0]);
  });
});

describe('computeProvisioningBackoffMs', () => {
  it('grows exponentially from the configured base', () => {
    const first = computeProvisioningBackoffMs(1);
    expect(first).toBeGreaterThanOrEqual(15_000);
    expect(first).toBeLessThanOrEqual(30_000);

    const second = computeProvisioningBackoffMs(2);
    expect(second).toBeGreaterThanOrEqual(30_000);
    expect(second).toBeLessThanOrEqual(60_000);
  });

  it('caps at the configured maximum', () => {
    const late = computeProvisioningBackoffMs(12);
    expect(late).toBeGreaterThanOrEqual(900_000);
    expect(late).toBeLessThanOrEqual(1_800_000);
  });
});

describe('dispatchProvisioningJob (real module)', () => {
  it('rejects unknown provider/action pairs', async () => {
    const actual = await vi.importActual<
      typeof import('../../api/services/provisioningHandlers.js')
    >('../../api/services/provisioningHandlers.js');

    await expect(
      actual.dispatchProvisioningJob(jobRow({ provider: 'hetzner', action: 'create' }) as any),
    ).rejects.toThrow(/No provisioning handler/);
  });
});
