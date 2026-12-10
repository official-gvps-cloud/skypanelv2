import type { PoolClient } from 'pg';
import { query } from '../lib/database.js';
import type { PlatformAgentJobAction, PlatformAppDeployPayload } from '../lib/platformAgentProtocol.js';
import { logActivity } from './activityLogger.js';
import { PlatformBillingService } from './platformBillingService.js';

const READY_FROM = new Set(['provisioning', 'installing', 'degraded']);

/**
 * Notify the owner (SSE / Discord / Slack) when an App Platform server
 * first becomes ready after provision, reinstall, or a degraded recovery.
 * No-op unless previous status was transitioning and the row is now ready.
 */
export async function maybeLogPlatformServerReady(
  serverId: string,
  previousStatus: string | null | undefined,
  organizationId: string,
): Promise<void> {
  if (!READY_FROM.has(String(previousStatus || '')) || !organizationId) return;
  const row = (await query(
    `SELECT status, created_by, organization_id, label
     FROM platform_servers WHERE id = $1 AND organization_id = $2`,
    [serverId, organizationId],
  )).rows[0] as
    | { status: string; created_by: string | null; organization_id: string; label: string }
    | undefined;
  if (!row || row.status !== 'ready') return;
  await logActivity({
    userId: row.created_by || '00000000-0000-0000-0000-000000000000',
    organizationId: row.organization_id,
    eventType: 'platform.server.ready',
    entityType: 'platform_server',
    entityId: serverId,
    message: `Agent is ready on ${row.label}`,
    status: 'success',
  });
}

let jobKicker: ((serverId: string) => void) | null = null;

export function setPlatformJobKicker(fn: ((serverId: string) => void) | null) {
  jobKicker = fn;
}

export async function enqueuePlatformJob(
  input: {
    serverId: string;
    appId?: string | null;
    deploymentId?: string | null;
    action: PlatformAgentJobAction;
    payload: PlatformAppDeployPayload | Record<string, unknown>;
  },
  client?: PoolClient,
): Promise<{ id: string }> {
  const sql = `INSERT INTO platform_jobs (server_id, app_id, deployment_id, action, payload, status)
               VALUES ($1, $2, $3, $4, $5::jsonb, 'queued')
               RETURNING id`;
  const params = [
    input.serverId,
    input.appId ?? null,
    input.deploymentId ?? null,
    input.action,
    JSON.stringify(input.payload ?? {}),
  ];
  const result = client
    ? await client.query(sql, params)
    : await query(sql, params);
  const id = result.rows[0].id as string;
  try {
    jobKicker?.(input.serverId);
  } catch {
    // Bridge may not be initialized in tests
  }
  return { id };
}

export async function claimQueuedJobs(serverId: string, limit = 5) {
  const result = await query(
    `WITH picked AS (
       SELECT id FROM platform_jobs
       WHERE server_id = $1 AND status = 'queued'
         AND COALESCE((payload->>'notBefore')::timestamptz, '-infinity'::timestamptz) <= now()
       ORDER BY created_at ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     UPDATE platform_jobs j
     SET status = 'running', acked_at = now(), updated_at = now()
     FROM picked
     WHERE j.id = picked.id
     RETURNING j.id, j.action, j.payload, j.app_id, j.deployment_id`,
    [serverId, limit],
  );
  return result.rows as Array<{
    id: string;
    action: PlatformAgentJobAction;
    payload: Record<string, unknown>;
    app_id: string | null;
    deployment_id: string | null;
  }>;
}

export async function requeueJob(jobId: string, serverId: string) {
  await query(
    `UPDATE platform_jobs
     SET status = 'queued', acked_at = NULL, updated_at = now()
     WHERE id = $1 AND server_id = $2 AND status = 'running'`,
    [jobId, serverId],
  );
}

export async function requeueStaleRunningJobs() {
  await query(
    `UPDATE platform_jobs
     SET status = 'queued', acked_at = NULL, updated_at = now()
     WHERE status = 'running'
       AND acked_at IS NOT NULL
       AND acked_at < now() - interval '20 minutes'
       AND action NOT IN ('app.deploy', 'server.stack.install')`,
  );
}

/**
 * Hung createLinodeInstance / crash after debit: no Linode id after 15
 * minutes. Credit the unfulfilled purchase and keep the row as destroyed.
 */
export async function refundStaleProvisioningServers() {
  const stale = await query(
    `SELECT id, organization_id, created_by
     FROM platform_servers
     WHERE status = 'provisioning'
       AND provider_instance_id IS NULL
       AND created_at < now() - interval '15 minutes'`,
  );
  for (const row of stale.rows) {
    try {
      await PlatformBillingService.creditUnfulfilledPurchase({
        serverId: row.id,
        organizationId: row.organization_id,
        reason: 'The server was never created within 15 minutes',
        actorUserId: row.created_by,
      });
    } catch (err) {
      console.error(`Unfulfilled App Platform purchase refund failed for ${row.id}:`, err);
    }
  }
}

export async function markStaleInstallingServers() {
  await query(
    `UPDATE platform_servers
     SET status = 'degraded',
         agent_error = COALESCE(NULLIF(agent_error, ''), 'Agent did not enroll within 45 minutes'),
         updated_at = now()
     WHERE status = 'installing'
       AND created_at < now() - interval '45 minutes'
       AND last_heartbeat_at IS NULL
       AND status NOT IN ('destroyed', 'suspended')`,
  );
}

/**
 * First-boot / reinstall leftover: enroll + a recorded heartbeat already
 * happened, but hello never promoted `installing` → `ready`. Do not wait for
 * a live socket. Skip in-flight stack installs and reinstalls that wiped
 * `agent_enrolled_at`.
 */
export async function reconcileStuckInstallingServers(serverId?: string) {
  const result = await query(
    `UPDATE platform_servers s
     SET status = 'ready', updated_at = now()
     WHERE s.status = 'installing'
       AND s.agent_enrolled_at IS NOT NULL
       AND s.last_heartbeat_at IS NOT NULL
       AND ($1::uuid IS NULL OR s.id = $1)
       AND NOT EXISTS (
         SELECT 1 FROM platform_jobs j
         WHERE j.server_id = s.id
           AND j.action = 'server.stack.install'
           AND j.status IN ('queued', 'running')
       )
     RETURNING s.id, s.status, s.last_heartbeat_at, s.organization_id`,
    [serverId ?? null],
  );
  const rows = result.rows as Array<{ id: string; status: string; last_heartbeat_at: string; organization_id: string }>;
  for (const row of rows) {
    await maybeLogPlatformServerReady(row.id, 'installing', row.organization_id);
  }
  return rows;
}

export async function runPlatformMaintenance() {
  await reconcileStuckInstallingServers();
  await markStaleInstallingServers();
  await refundStaleProvisioningServers();
  await requeueStaleRunningJobs();
}

export type CancelledPlatformJob = {
  id: string;
  server_id: string;
  app_id: string | null;
  deployment_id: string | null;
  action: string;
};

export type CancelQueuedPlatformJobsResult = {
  cancelled: number;
  byAction: Record<string, number>;
  jobs: CancelledPlatformJob[];
};

/**
 * Soft-cancel waiting jobs only. Running jobs stay on the agent.
 * Unwinds queued deployments and orphan `deploying` apps so the UI
 * does not poll forever after a queue drain.
 */
export async function cancelQueuedPlatformJobs(opts?: {
  serverId?: string | null;
  reason?: string;
}): Promise<CancelQueuedPlatformJobsResult> {
  const serverId = opts?.serverId ?? null;
  const reason = (opts?.reason || 'Cancelled by admin').trim() || 'Cancelled by admin';

  const result = await query(
    `UPDATE platform_jobs
     SET status = 'cancelled',
         finished_at = now(),
         error_message = COALESCE(error_message, $2),
         updated_at = now()
     WHERE status = 'queued'
       AND ($1::uuid IS NULL OR server_id = $1)
     RETURNING id, server_id, app_id, deployment_id, action`,
    [serverId, reason],
  );

  const jobs = (result.rows || []) as CancelledPlatformJob[];
  await unwindCancelledPlatformJobs(jobs, reason);

  const byAction: Record<string, number> = {};
  for (const job of jobs) {
    byAction[job.action] = (byAction[job.action] || 0) + 1;
  }
  return { cancelled: jobs.length, byAction, jobs };
}

/**
 * Shared unwind for cancelled jobs: flips linked queued deployments to
 * cancelled and settles apps stranded in `deploying`. An app with a prior
 * succeeded deploy keeps running; only never-deployed apps become failed.
 */
async function unwindCancelledPlatformJobs(jobs: CancelledPlatformJob[], reason: string): Promise<void> {
  if (jobs.length === 0) return;

  const jobIds = jobs.map((job) => job.id);
  await query(
    `UPDATE platform_deployments d
     SET status = 'cancelled',
         finished_at = now(),
         error_message = COALESCE(d.error_message, $2)
     FROM platform_jobs j
     WHERE j.deployment_id = d.id
       AND j.id = ANY($1::uuid[])
       AND d.status = 'queued'`,
    [jobIds, reason],
  );

  const appIds = [...new Set(jobs.map((job) => job.app_id).filter((id): id is string => Boolean(id)))];
  if (appIds.length === 0) return;
  await query(
    `UPDATE platform_apps a
     SET status = CASE
           WHEN EXISTS (
             SELECT 1 FROM platform_deployments d
             WHERE d.app_id = a.id AND d.status = 'succeeded'
           ) THEN 'running'
           ELSE 'failed'
         END,
         updated_at = now()
     WHERE a.id = ANY($1::uuid[])
       AND a.status = 'deploying'
       AND NOT EXISTS (
         SELECT 1 FROM platform_jobs j
         WHERE j.app_id = a.id
           AND j.action = 'app.deploy'
           AND j.status IN ('queued', 'running')
       )`,
    [appIds],
  );
}

export class PlatformJobCancelError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Customer single-job cancel. Only a still-`queued` row can be cancelled —
 * once the agent claims it the job runs to completion. Org-scoped so a job
 * on someone else's server looks like a 404.
 */
export async function cancelQueuedPlatformJob(opts: {
  jobId: string;
  organizationId: string;
  reason?: string;
}): Promise<CancelledPlatformJob> {
  const reason = (opts.reason || 'Cancelled by user').trim() || 'Cancelled by user';

  const cancelled = await query(
    `UPDATE platform_jobs j
     SET status = 'cancelled',
         finished_at = now(),
         error_message = COALESCE(j.error_message, $3),
         updated_at = now()
     FROM platform_servers s
     WHERE j.id = $1
       AND s.id = j.server_id
       AND s.organization_id = $2
       AND j.status = 'queued'
     RETURNING j.id, j.server_id, j.app_id, j.deployment_id, j.action`,
    [opts.jobId, opts.organizationId, reason],
  );
  if (cancelled.rows.length > 0) {
    const job = cancelled.rows[0] as CancelledPlatformJob;
    await unwindCancelledPlatformJobs([job], reason);
    return job;
  }

  const found = await query(
    `SELECT j.status, s.organization_id AS org_id
     FROM platform_jobs j
     JOIN platform_servers s ON s.id = j.server_id
     WHERE j.id = $1`,
    [opts.jobId],
  );
  if (!found.rows.length || found.rows[0].org_id !== opts.organizationId) {
    throw new PlatformJobCancelError('Job not found', 404);
  }
  throw new PlatformJobCancelError(
    found.rows[0].status === 'running'
      ? 'Job already started and cannot be cancelled'
      : 'Job is no longer queued',
    409,
  );
}

/**
 * Cancel the queued `app.deploy` behind a deployment row. This is what the
 * Deployments UI calls — the customer cancels a deploy, not a job id.
 */
export async function cancelQueuedPlatformDeployment(opts: {
  appId: string;
  deploymentId: string;
  organizationId: string;
  reason?: string;
}): Promise<CancelledPlatformJob> {
  const jobRow = (await query(
    `SELECT j.id
     FROM platform_jobs j
     JOIN platform_servers s ON s.id = j.server_id
     WHERE j.deployment_id = $1
       AND j.app_id = $2
       AND s.organization_id = $3
       AND j.action = 'app.deploy'
     ORDER BY j.created_at DESC
     LIMIT 1`,
    [opts.deploymentId, opts.appId, opts.organizationId],
  )).rows[0];
  if (!jobRow) throw new PlatformJobCancelError('Deployment not found', 404);
  return cancelQueuedPlatformJob({
    jobId: jobRow.id,
    organizationId: opts.organizationId,
    reason: opts.reason,
  });
}

export async function markJobFinished(
  jobId: string,
  serverId: string,
  status: 'succeeded' | 'failed',
  errorMessage?: string | null,
  logText?: string | null,
) {
  await query(
    `UPDATE platform_jobs
     SET status = $3, finished_at = now(), error_message = $4, log_text = COALESCE($5, log_text)
     WHERE id = $1 AND server_id = $2 AND status = 'running'`,
    [jobId, serverId, status, errorMessage ?? null, logText ?? null],
  );
}

/** @deprecated use claimQueuedJobs */
export async function listQueuedJobs(serverId: string, limit = 10) {
  return claimQueuedJobs(serverId, limit);
}

/** @deprecated claimQueuedJobs already marks running */
export async function markJobAcked(jobId: string, serverId: string) {
  await query(
    `UPDATE platform_jobs
     SET status = 'running', acked_at = now()
     WHERE id = $1 AND server_id = $2 AND status = 'queued'`,
    [jobId, serverId],
  );
}
