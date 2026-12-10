/**
 * Durable provisioning job queue (WiseCP-style "every provider job on the
 * record"). All Linode / Enhance lifecycle operations (create, terminate,
 * suspend, unsuspend) are recorded as provisioning_jobs rows and executed by
 * the dispatcher in provisioningHandlers.ts — never fire-and-forget.
 *
 * Two processing modes:
 *  - Inline drain: request-path callers enqueue then immediately await
 *    processProvisioningJobById(id, { rescheduleOnFailure: false }) so the
 *    response contract is unchanged, but the job row persists for admin retry.
 *  - Background worker: startProvisioningQueueWorker() (registered in
 *    api/server.ts under STARTUP_SIDE_EFFECTS_ENABLED) claims due pending jobs
 *    with FOR UPDATE SKIP LOCKED and retries with exponential backoff until
 *    max_attempts, then marks the job failed for one-click retry in the admin
 *    queue UI.
 */

import { query } from "../lib/database.js";
import { config } from "../config/index.js";
import { logActivity } from "./activityLogger.js";
import { dispatchProvisioningJob } from "./provisioningHandlers.js";

export type ProvisioningJobStatus = "pending" | "running" | "succeeded" | "failed";

export interface ProvisioningJob {
  id: string;
  organization_id: string;
  provider: string;
  action: string;
  target_type: string;
  target_id: string | null;
  payload: Record<string, any>;
  result: Record<string, any> | null;
  status: ProvisioningJobStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  run_at: string;
  created_at: string;
  updated_at: string;
}

export interface EnqueueProvisioningJobInput {
  organizationId: string;
  provider: "linode" | "enhance";
  action: string;
  targetType: string;
  targetId?: string | null;
  payload?: Record<string, any>;
  maxAttempts?: number;
  runAt?: Date;
  /** Actor responsible for the enqueue (customer or admin), for activity log. */
  userId?: string | null;
}

export interface ProcessProvisioningJobResult {
  job: ProvisioningJob;
  result: Record<string, any>;
}

export interface ProvisioningJobListFilters {
  status?: ProvisioningJobStatus;
  provider?: string;
  organizationId?: string;
  limit?: number;
  offset?: number;
}

const VALID_STATUSES: ReadonlySet<string> = new Set([
  "pending",
  "running",
  "succeeded",
  "failed",
]);

const DEFAULT_MAX_ATTEMPTS = 3;
const MAX_LAST_ERROR_LENGTH = 2000;
/** Jobs left 'running' longer than this are assumed crashed and re-queued. */
const STALE_RUNNING_MINUTES = 10;
const WORKER_BATCH_LIMIT = 10;

/** Plaintext secret keys that must never land in provisioning_jobs.payload. */
const PLAINTEXT_SECRET_KEYS = new Set([
  "password",
  "rootpassword",
  "root_pass",
  "root_password",
  "token",
  "api_key",
  "apikey",
  "secret",
  "authorization",
  "private_key",
  "ssh_private_key",
  "access_token",
]);

function stripPlaintextSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripPlaintextSecrets);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (PLAINTEXT_SECRET_KEYS.has(key.toLowerCase())) {
      continue;
    }
    out[key] = stripPlaintextSecrets(nested);
  }
  return out;
}

const toErrorMessage = (err: unknown): string => {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.length > MAX_LAST_ERROR_LENGTH
    ? `${raw.slice(0, MAX_LAST_ERROR_LENGTH)}…`
    : raw;
};

/**
 * Exponential backoff for the attempt that just failed (1-based): base, 2x,
 * 4x, … capped at the configured max. Small full-jitter avoids a retry herd
 * when a provider outage ends.
 */
export function computeProvisioningBackoffMs(attempts: number): number {
  const base = config.PROVISIONING_RETRY_BASE_MS;
  const cap = config.PROVISIONING_RETRY_MAX_MS;
  const exp = Math.min(base * 2 ** Math.max(0, attempts - 1), cap);
  return Math.floor(exp / 2 + Math.random() * (exp / 2));
}

async function logProvisioningActivity(
  job: Pick<ProvisioningJob, "id" | "organization_id" | "provider" | "action" | "target_type" | "target_id">,
  userId: string | null | undefined,
  eventType: string,
  message: string,
  status: "success" | "warning" | "error" | "info",
  metadata: Record<string, any> = {},
): Promise<void> {
  try {
    await logActivity({
      userId: userId ?? null,
      organizationId: job.organization_id,
      eventType,
      entityType: "provisioning_job",
      entityId: job.id,
      message,
      status,
      // Bookkeeping events must not trigger per-event notification emails;
      // the underlying lifecycle events (vps.create, hosting.purchase.*, …)
      // carry their own notifications.
      suppressNotification: true,
      metadata: {
        provider: job.provider,
        action: job.action,
        target_type: job.target_type,
        target_id: job.target_id,
        ...metadata,
      },
    });
  } catch (err) {
    console.warn("Failed to log provisioning activity:", err);
  }
}

export async function enqueueProvisioningJob(
  input: EnqueueProvisioningJobInput,
): Promise<ProvisioningJob> {
  const maxAttempts =
    Number.isInteger(input.maxAttempts) && (input.maxAttempts as number) > 0
      ? (input.maxAttempts as number)
      : DEFAULT_MAX_ATTEMPTS;

  const result = await query(
    `INSERT INTO provisioning_jobs
       (organization_id, provider, action, target_type, target_id, payload, max_attempts, run_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
     RETURNING *`,
    [
      input.organizationId,
      input.provider,
      input.action,
      input.targetType,
      input.targetId ?? null,
      JSON.stringify(stripPlaintextSecrets(input.payload ?? {})),
      maxAttempts,
      (input.runAt ?? new Date()).toISOString(),
    ],
  );
  const job = result.rows[0] as ProvisioningJob;

  await logProvisioningActivity(
    job,
    input.userId,
    "provisioning.enqueued",
    `Enqueued ${job.provider} ${job.action} provisioning job`,
    "info",
  );

  return job;
}

export async function getProvisioningJob(jobId: string): Promise<ProvisioningJob | null> {
  const result = await query("SELECT * FROM provisioning_jobs WHERE id = $1", [jobId]);
  return (result.rows[0] as ProvisioningJob) ?? null;
}

/**
 * The background worker can win the claim race against an inline drain (the
 * job is enqueued with run_at = now()). When that happens, wait for the worker
 * to reach a terminal state and return the persisted result so the request
 * path still gets its answer instead of a spurious "not claimable" 500.
 */
async function waitForClaimedJob(
  jobId: string,
  timeoutMs = 120_000,
): Promise<ProcessProvisioningJobResult> {
  const deadline = Date.now() + timeoutMs;
  let current = await getProvisioningJob(jobId);
  while (current && current.status === "running" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    current = await getProvisioningJob(jobId);
  }
  if (!current) {
    throw new Error("Provisioning job not found");
  }
  if (current.status === "succeeded") {
    return { job: current, result: current.result ?? {} };
  }
  if (current.status === "failed") {
    throw new Error(current.last_error ?? "Provisioning job failed");
  }
  throw new Error(
    `Timed out waiting for provisioning job ${jobId} (status=${current.status})`,
  );
}

/**
 * Claim and execute one job. On failure either reschedules it with backoff
 * (worker mode, while attempts remain) or marks it failed immediately (inline
 * mode — the request path reports the error and an admin retries manually).
 * The handler error is always rethrown so inline callers keep today's error
 * responses.
 */
export async function processProvisioningJobById(
  jobId: string,
  options: { rescheduleOnFailure?: boolean } = {},
): Promise<ProcessProvisioningJobResult> {
  const rescheduleOnFailure = options.rescheduleOnFailure === true;

  const claimed = await query(
    `UPDATE provisioning_jobs
     SET status = 'running', attempts = attempts + 1, updated_at = NOW()
     WHERE id = $1 AND status = 'pending' AND run_at <= NOW()
     RETURNING *`,
    [jobId],
  );

  if (claimed.rows.length === 0) {
    const current = await getProvisioningJob(jobId);
    if (!current) {
      throw new Error("Provisioning job not found");
    }
    if (current.status === "running") {
      return waitForClaimedJob(jobId);
    }
    throw new Error(
      `Provisioning job ${jobId} is not claimable (status=${current.status})`,
    );
  }

  const job = claimed.rows[0] as ProvisioningJob;

  try {
    const result = (await dispatchProvisioningJob(job)) ?? {};
    const succeeded = await query(
      `UPDATE provisioning_jobs
       SET status = 'succeeded', last_error = NULL, result = $2::jsonb, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [job.id, JSON.stringify(result)],
    );
    return { job: succeeded.rows[0] as ProvisioningJob, result };
  } catch (err) {
    const message = toErrorMessage(err);
    const attempts = Number(job.attempts);
    const maxAttempts = Number(job.max_attempts);

    if (rescheduleOnFailure && attempts < maxAttempts) {
      const runAt = new Date(Date.now() + computeProvisioningBackoffMs(attempts));
      await query(
        `UPDATE provisioning_jobs
         SET status = 'pending', last_error = $2, run_at = $3, updated_at = NOW()
         WHERE id = $1`,
        [job.id, message, runAt.toISOString()],
      );
    } else {
      const failed = await query(
        `UPDATE provisioning_jobs
         SET status = 'failed', last_error = $2, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [job.id, message],
      );
      await logProvisioningActivity(
        (failed.rows[0] as ProvisioningJob) ?? job,
        (job.payload as any)?.userId ?? null,
        "provisioning.failed",
        `Provisioning job ${job.provider} ${job.action} failed: ${message}`,
        "error",
        { attempts, max_attempts: maxAttempts },
      );
    }

    throw err;
  }
}

/**
 * Worker tick: recover crashed runners, then claim due pending jobs one at a
 * time (SKIP LOCKED so multiple panel processes can run workers safely) and
 * dispatch them with backoff rescheduling.
 */
export async function processPendingProvisioningJobs(
  limit: number = WORKER_BATCH_LIMIT,
): Promise<{ claimed: number; succeeded: number; failed: number; rescheduled: number }> {
  // Crash recovery: a worker that died mid-job leaves the row 'running'
  // forever without this sweep.
  await query(
    `UPDATE provisioning_jobs
     SET status = 'pending', updated_at = NOW()
     WHERE status = 'running'
       AND updated_at < NOW() - INTERVAL '${STALE_RUNNING_MINUTES} minutes'`,
  );

  const stats = { claimed: 0, succeeded: 0, failed: 0, rescheduled: 0 };

  for (let i = 0; i < limit; i += 1) {
    const claimed = await query(
      `UPDATE provisioning_jobs
       SET status = 'running', attempts = attempts + 1, updated_at = NOW()
       WHERE id = (
         SELECT id FROM provisioning_jobs
         WHERE status = 'pending' AND run_at <= NOW()
         ORDER BY run_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
    );

    if (claimed.rows.length === 0) {
      break;
    }

    const job = claimed.rows[0] as ProvisioningJob;
    stats.claimed += 1;

    try {
      const result = (await dispatchProvisioningJob(job)) ?? {};
      await query(
        `UPDATE provisioning_jobs
         SET status = 'succeeded', last_error = NULL, result = $2::jsonb, updated_at = NOW()
         WHERE id = $1`,
        [job.id, JSON.stringify(result)],
      );
      stats.succeeded += 1;
    } catch (err) {
      const message = toErrorMessage(err);
      const attempts = Number(job.attempts);
      const maxAttempts = Number(job.max_attempts);

      if (attempts < maxAttempts) {
        const runAt = new Date(Date.now() + computeProvisioningBackoffMs(attempts));
        await query(
          `UPDATE provisioning_jobs
           SET status = 'pending', last_error = $2, run_at = $3, updated_at = NOW()
           WHERE id = $1`,
          [job.id, message, runAt.toISOString()],
        );
        stats.rescheduled += 1;
      } else {
        await query(
          `UPDATE provisioning_jobs
           SET status = 'failed', last_error = $2, updated_at = NOW()
           WHERE id = $1`,
          [job.id, message],
        );
        stats.failed += 1;
        await logProvisioningActivity(
          job,
          (job.payload as any)?.userId ?? null,
          "provisioning.failed",
          `Provisioning job ${job.provider} ${job.action} failed: ${message}`,
          "error",
          { attempts, max_attempts: maxAttempts },
        );
      }
    }
  }

  return stats;
}

/**
 * One-click retry: reset a failed job to pending with a fresh attempt budget.
 * Callers (admin route) usually follow with processProvisioningJobById for
 * immediate feedback; the worker picks it up otherwise.
 */
export async function retryProvisioningJob(
  jobId: string,
  actorUserId?: string | null,
): Promise<ProvisioningJob> {
  const result = await query(
    `UPDATE provisioning_jobs
     SET status = 'pending', attempts = 0, last_error = NULL, run_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND status = 'failed'
       AND coalesce(last_error, '') NOT LIKE '%[dismissed]%'
     RETURNING *`,
    [jobId],
  );

  if (result.rows.length === 0) {
    const current = await getProvisioningJob(jobId);
    if (!current) {
      throw new Error("Provisioning job not found");
    }
    if (String(current.last_error || "").includes("[dismissed]")) {
      throw new Error("Dismissed provisioning jobs cannot be retried");
    }
    throw new Error(
      `Only failed provisioning jobs can be retried (status=${current.status})`,
    );
  }

  const job = result.rows[0] as ProvisioningJob;
  await logProvisioningActivity(
    job,
    actorUserId,
    "provisioning.retried",
    `Retry requested for ${job.provider} ${job.action} provisioning job`,
    "info",
  );
  return job;
}

export async function retryAllFailedProvisioningJobs(
  actorUserId?: string | null,
): Promise<{ count: number }> {
  const result = await query(
    `UPDATE provisioning_jobs
     SET status = 'pending', attempts = 0, last_error = NULL, run_at = NOW(), updated_at = NOW()
     WHERE status = 'failed'
       AND coalesce(last_error, '') NOT LIKE '%[dismissed]%'
     RETURNING id, organization_id, provider, action, target_type, target_id`,
  );

  const count = result.rowCount ?? result.rows.length;
  if (count > 0) {
    await logProvisioningActivity(
      {
        id: result.rows[0].id,
        organization_id: result.rows[0].organization_id,
        provider: "all",
        action: "retry_all_failed",
        target_type: "provisioning_job",
        target_id: null,
      },
      actorUserId,
      "provisioning.retry_all",
      `Retry requested for ${count} failed provisioning job${count === 1 ? "" : "s"}`,
      "info",
      { count },
    );
  }

  return { count };
}

export async function cancelPendingProvisioningJob(
  jobId: string,
  actorUserId?: string | null,
): Promise<ProvisioningJob> {
  const result = await query(
    `UPDATE provisioning_jobs
     SET status = 'failed', last_error = 'Canceled by admin before run', updated_at = NOW()
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [jobId],
  );
  if (result.rows.length === 0) {
    const current = await getProvisioningJob(jobId);
    if (!current) {
      throw new Error("Provisioning job not found");
    }
    throw new Error(`Only pending provisioning jobs can be canceled (status=${current.status})`);
  }
  const job = result.rows[0] as ProvisioningJob;
  await logProvisioningActivity(
    job,
    actorUserId,
    "provisioning.canceled",
    `Canceled pending ${job.provider} ${job.action} provisioning job`,
    "warning",
  );
  return job;
}

export async function dismissFailedProvisioningJob(
  jobId: string,
  actorUserId?: string | null,
): Promise<ProvisioningJob> {
  const result = await query(
    `UPDATE provisioning_jobs
     SET last_error = CASE
           WHEN last_error IS NULL OR last_error = '' THEN 'Dismissed by admin'
           WHEN last_error LIKE '%[dismissed]%' THEN last_error
           ELSE last_error || ' [dismissed]'
         END,
         updated_at = NOW()
     WHERE id = $1 AND status = 'failed'
     RETURNING *`,
    [jobId],
  );
  if (result.rows.length === 0) {
    const current = await getProvisioningJob(jobId);
    if (!current) {
      throw new Error("Provisioning job not found");
    }
    throw new Error(`Only failed provisioning jobs can be dismissed (status=${current.status})`);
  }
  const job = result.rows[0] as ProvisioningJob;
  await logProvisioningActivity(
    job,
    actorUserId,
    "provisioning.dismissed",
    `Dismissed failed ${job.provider} ${job.action} provisioning job`,
    "info",
  );
  return job;
}

export async function listProvisioningJobs(
  filters: ProvisioningJobListFilters = {},
): Promise<{
  jobs: ProvisioningJob[];
  total: number;
  summary: Record<ProvisioningJobStatus, number>;
}> {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);

  const where: string[] = [];
  const params: any[] = [];

  if (filters.status && VALID_STATUSES.has(filters.status)) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (filters.provider && /^[a-z0-9_-]+$/i.test(filters.provider)) {
    params.push(filters.provider);
    where.push(`provider = $${params.length}`);
  }
  if (filters.organizationId) {
    params.push(filters.organizationId);
    where.push(`organization_id = $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM provisioning_jobs ${whereSql}`,
    params,
  );

  params.push(limit);
  const limitParam = params.length;
  params.push(offset);
  const offsetParam = params.length;

  const jobsResult = await query(
    `SELECT * FROM provisioning_jobs
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    params,
  );

  const summaryResult = await query(
    `SELECT status, COUNT(*)::int AS count
     FROM provisioning_jobs
     GROUP BY status`,
  );

  const summary: Record<ProvisioningJobStatus, number> = {
    pending: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
  };
  for (const row of summaryResult.rows) {
    if (VALID_STATUSES.has(row.status)) {
      summary[row.status as ProvisioningJobStatus] = Number(row.count);
    }
  }

  return {
    jobs: jobsResult.rows as ProvisioningJob[],
    total: Number(countResult.rows[0]?.total ?? 0),
    summary,
  };
}

let workerTimer: NodeJS.Timeout | null = null;
let workerTickInFlight = false;

/**
 * Start the background provisioning worker. Called once from api/server.ts
 * inside the STARTUP_SIDE_EFFECTS_ENABLED gate, alongside the other crons.
 */
export function startProvisioningQueueWorker(): void {
  if (workerTimer) {
    return;
  }

  const intervalMs = Math.max(1000, config.PROVISIONING_WORKER_INTERVAL_MS);

  const tick = async () => {
    if (workerTickInFlight) {
      return;
    }
    workerTickInFlight = true;
    try {
      const stats = await processPendingProvisioningJobs();
      if (stats.claimed > 0) {
        console.log("Provisioning worker tick", stats);
      }
    } catch (err) {
      // A missing table (migration not applied yet) must not spam every tick
      // at error level; anything else is real and logged loudly.
      const msg = (err as Error)?.message?.toLowerCase() ?? "";
      if (msg.includes("relation") && msg.includes("does not exist")) {
        console.warn("Provisioning worker: provisioning_jobs table missing; skipping tick");
      } else {
        console.error("Provisioning worker tick failed:", err);
      }
    } finally {
      workerTickInFlight = false;
    }
  };

  workerTimer = setInterval(() => {
    void tick();
  }, intervalMs);

  console.log(`🔧 Provisioning queue worker started (interval ${intervalMs}ms)`);
}
