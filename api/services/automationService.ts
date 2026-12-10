/**
 * Automation catalog: named, pausable wrappers around existing panel crons.
 *
 * Registration writes definition rows (fail-open if the 180 tables are missing).
 * Timers are started separately via startAutomationScheduler() so
 * STARTUP_SIDE_EFFECTS_ENABLED still gates the actual setInterval/setTimeout
 * work. Recording a run is also fail-open: a DB hiccup logs a throttled
 * warning and the job still executes.
 */
import { query, getDbClient } from "../lib/database.js";
import { logActivity } from "./activityLogger.js";

/** Stable advisory lock key for the hourly billing tick (prevents overlap). */
export const BILLING_TICK_ADVISORY_LOCK_KEY = 0x5b1001b1; // "SBILLING" truncated

export type AutomationTrigger = "scheduled" | "manual" | "initial" | "self_test";
export type AutomationRunStatus = "running" | "success" | "skipped" | "error";

export interface AutomationRunContext {
  trigger: AutomationTrigger;
}

export interface AutomationTaskDefinition {
  key: string;
  name: string;
  description?: string;
  scheduleLabel: string;
  /** null = tick-driven / on-demand (no own timer). */
  intervalMs: number | null;
  initialDelayMs?: number;
  advisoryLockKey?: number;
  run: (ctx: AutomationRunContext) => Promise<unknown>;
}

export interface AutomationTaskView {
  id: string;
  key: string;
  name: string;
  description: string | null;
  scheduleLabel: string;
  intervalMs: number | null;
  tickDriven: boolean;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: AutomationRunStatus | null;
  lastDurationMs: number | null;
  lastError: string | null;
}

export interface AutomationRunView {
  id: string;
  taskKey: string;
  status: AutomationRunStatus;
  trigger: AutomationTrigger;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  error: string | null;
  meta: Record<string, unknown>;
}

export interface AutomationSelfTestCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface AutomationSelfTestResult {
  ok: boolean;
  checks: AutomationSelfTestCheck[];
  schedulerRunning: boolean;
}

export class AutomationTaskNotFoundError extends Error {
  constructor(key: string) {
    super(`Automation task not found: ${key}`);
    this.name = "AutomationTaskNotFoundError";
  }
}

const RETENTION_PER_TASK = 1000;
const PERSIST_WARN_THROTTLE_MS = 60_000;

type RegistryEntry = AutomationTaskDefinition;

const registry = new Map<string, RegistryEntry>();
const enabledOverride = new Map<string, boolean>();
const timers = new Map<
  string,
  { interval?: ReturnType<typeof setInterval>; initial?: ReturnType<typeof setTimeout> }
>();

let schedulerRunning = false;
let billingLockDepth = 0;
let lastPersistWarnAt = 0;

function warnPersist(context: string, error: unknown): void {
  const now = Date.now();
  if (now - lastPersistWarnAt < PERSIST_WARN_THROTTLE_MS) return;
  lastPersistWarnAt = now;
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`automation catalog persist failed (${context}): ${message}`);
}

async function persistOpen<T>(
  context: string,
  work: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    warnPersist(context, error);
    return undefined;
  }
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

async function upsertTaskDefinition(task: AutomationTaskDefinition): Promise<{
  id: string;
  enabled: boolean;
} | undefined> {
  return persistOpen("upsert-task", async () => {
    const result = await query(
      `INSERT INTO automation_tasks (key, name, description, schedule_label, interval_ms, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (key) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         schedule_label = EXCLUDED.schedule_label,
         interval_ms = EXCLUDED.interval_ms,
         updated_at = NOW()
       RETURNING id, enabled`,
      [
        task.key,
        task.name,
        task.description ?? null,
        task.scheduleLabel,
        task.intervalMs,
      ],
    );
    const row = result.rows?.[0];
    if (!row) return undefined;
    if (!enabledOverride.has(task.key)) {
      enabledOverride.set(task.key, Boolean(row.enabled));
    }
    return { id: String(row.id), enabled: Boolean(row.enabled) };
  });
}

async function loadEnabled(key: string): Promise<boolean> {
  if (enabledOverride.has(key)) return enabledOverride.get(key) as boolean;
  const row = await persistOpen("load-enabled", async () => {
    const result = await query(
      `SELECT enabled FROM automation_tasks WHERE key = $1`,
      [key],
    );
    return result.rows?.[0] as { enabled?: boolean } | undefined;
  });
  if (row && typeof row.enabled === "boolean") {
    enabledOverride.set(key, row.enabled);
    return row.enabled;
  }
  return true;
}

async function withAdvisoryLock<T>(
  key: number | undefined,
  label: string,
  work: () => Promise<T>,
): Promise<{ skipped: boolean; value?: T }> {
  if (!key) {
    return { skipped: false, value: await work() };
  }

  if (key === BILLING_TICK_ADVISORY_LOCK_KEY && billingLockDepth > 0) {
    billingLockDepth += 1;
    try {
      return { skipped: false, value: await work() };
    } finally {
      billingLockDepth -= 1;
    }
  }

  const client = await getDbClient();
  try {
    const lockResult = await client.query(
      'SELECT pg_try_advisory_lock($1) AS acquired',
      [key],
    );
    const acquired = Boolean(lockResult.rows[0]?.acquired);
    if (!acquired) {
      console.warn(
        `⏭️ Skipping ${label} — another process holds the advisory lock`,
      );
      return { skipped: true };
    }
    if (key === BILLING_TICK_ADVISORY_LOCK_KEY) {
      billingLockDepth += 1;
    }
    try {
      return { skipped: false, value: await work() };
    } finally {
      if (key === BILLING_TICK_ADVISORY_LOCK_KEY) {
        billingLockDepth -= 1;
      }
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [key]);
      } catch (unlockErr) {
        console.error(
          `Failed to release advisory lock after ${label}:`,
          unlockErr,
        );
      }
    }
  } finally {
    client.release();
  }
}

async function insertRunningRow(params: {
  taskId: string;
  trigger: AutomationTrigger;
  meta?: Record<string, unknown>;
}): Promise<string | undefined> {
  const inserted = await persistOpen("insert-run", async () => {
    const result = await query(
      `INSERT INTO automation_task_runs (task_id, status, trigger, meta)
       VALUES ($1, 'running', $2, $3::jsonb)
       RETURNING id`,
      [params.taskId, params.trigger, JSON.stringify(params.meta ?? {})],
    );
    return result.rows?.[0]?.id as string | undefined;
  });
  if (inserted) {
    await persistOpen("mark-running", async () => {
      await query(
        `UPDATE automation_tasks
         SET last_run_at = NOW(), last_status = 'running', last_error = NULL, updated_at = NOW()
         WHERE id = $1`,
        [params.taskId],
      );
    });
  }
  return inserted;
}

async function finalizeRun(params: {
  taskId: string;
  runId?: string;
  status: Exclude<AutomationRunStatus, "running">;
  durationMs: number;
  error?: string | null;
  meta?: Record<string, unknown>;
}): Promise<void> {
  await persistOpen("finalize-run", async () => {
    if (params.runId) {
      await query(
        `UPDATE automation_task_runs
         SET status = $2,
             finished_at = NOW(),
             duration_ms = $3,
             error = $4,
             meta = COALESCE(meta, '{}'::jsonb) || $5::jsonb
         WHERE id = $1`,
        [
          params.runId,
          params.status,
          params.durationMs,
          params.error ?? null,
          JSON.stringify(params.meta ?? {}),
        ],
      );
    }
    await query(
      `UPDATE automation_tasks
       SET last_run_at = NOW(),
           last_status = $2,
           last_duration_ms = $3,
           last_error = $4,
           updated_at = NOW()
       WHERE id = $1`,
      [params.taskId, params.status, params.durationMs, params.error ?? null],
    );
  });
}

async function resolveTaskRow(task: AutomationTaskDefinition): Promise<{
  id: string;
  enabled: boolean;
}> {
  const upserted = await upsertTaskDefinition(task);
  if (upserted) return upserted;
  return { id: task.key, enabled: await loadEnabled(task.key) };
}

async function executeRegisteredTask(
  task: AutomationTaskDefinition,
  options: {
    trigger: AutomationTrigger;
    bypassEnabled?: boolean;
    existingRunId?: string;
    existingTaskId?: string;
  },
): Promise<{ skipped: boolean; status: AutomationRunStatus; runId?: string }> {
  const persisted = options.existingTaskId
    ? { id: options.existingTaskId, enabled: true }
    : await resolveTaskRow(task);

  if (!options.bypassEnabled) {
    const enabled = await loadEnabled(task.key);
    if (!enabled) {
      return { skipped: true, status: "skipped" };
    }
  }

  const runId =
    options.existingRunId ??
    (await insertRunningRow({
      taskId: persisted.id,
      trigger: options.trigger,
    }));

  const started = Date.now();
  try {
    const lock = await withAdvisoryLock(
      task.advisoryLockKey,
      task.key,
      () => task.run({ trigger: options.trigger }),
    );
    const durationMs = Date.now() - started;
    if (lock.skipped) {
      await finalizeRun({
        taskId: persisted.id,
        runId,
        status: "skipped",
        durationMs,
        error: "advisory lock held",
        meta: { trigger: options.trigger },
      });
      return { skipped: true, status: "skipped", runId };
    }
    await finalizeRun({
      taskId: persisted.id,
      runId,
      status: "success",
      durationMs,
      meta: { trigger: options.trigger },
    });
    return { skipped: false, status: "success", runId };
  } catch (error) {
    const durationMs = Date.now() - started;
    const message = error instanceof Error ? error.message : String(error);
    await finalizeRun({
      taskId: persisted.id,
      runId,
      status: "error",
      durationMs,
      error: message,
      meta: { trigger: options.trigger },
    });
    throw error;
  }
}

export function registerAutomationTask(task: AutomationTaskDefinition): void {
  if (!task?.key) {
    throw new Error("Automation task key is required");
  }
  registry.set(task.key, task);
  void upsertTaskDefinition(task);
}

export async function executeAutomationTask(
  key: string,
  options: {
    trigger?: AutomationTrigger;
    bypassEnabled?: boolean;
  } = {},
): Promise<{ skipped: boolean; status: AutomationRunStatus; runId?: string }> {
  const task = registry.get(key);
  if (!task) throw new AutomationTaskNotFoundError(key);
  return executeRegisteredTask(task, {
    trigger: options.trigger ?? "scheduled",
    bypassEnabled: options.bypassEnabled,
  });
}

export async function runAutomationTaskNow(
  key: string,
  actor?: { userId?: string; organizationId?: string | null },
): Promise<AutomationRunView> {
  const task = registry.get(key);
  if (!task) throw new AutomationTaskNotFoundError(key);

  const persisted = await resolveTaskRow(task);
  const runId = await insertRunningRow({
    taskId: persisted.id,
    trigger: "manual",
    meta: { trigger: "manual" },
  });

  if (actor?.userId) {
    await logActivity({
      userId: actor.userId,
      organizationId: actor.organizationId ?? null,
      eventType: "automation.task_run",
      entityType: "automation_task",
      entityId: key,
      message: `Triggered automation task ${key}`,
      status: "info",
      metadata: { key },
    });
  }

  void executeRegisteredTask(task, {
    trigger: "manual",
    bypassEnabled: true,
    existingRunId: runId,
    existingTaskId: persisted.id,
  }).catch((error) => {
    console.error(`Manual automation run failed (${key}):`, error);
  });

  return {
    id: runId ?? key,
    taskKey: key,
    status: "running",
    trigger: "manual",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    durationMs: null,
    error: null,
    meta: { trigger: "manual" },
  };
}

export async function listAutomationTasks(): Promise<AutomationTaskView[]> {
  const dbRows = (await persistOpen("list-tasks", async () => {
    const result = await query(
      `SELECT key, id, enabled, last_run_at, last_status, last_duration_ms, last_error
       FROM automation_tasks`,
    );
    return (result.rows ?? []) as Array<{
      key: string;
      id: string;
      enabled: boolean;
      last_run_at: unknown;
      last_status: AutomationRunStatus | null;
      last_duration_ms: number | null;
      last_error: string | null;
    }>;
  })) ?? [];

  const byKey = new Map(dbRows.map((row) => [row.key, row]));
  const views: AutomationTaskView[] = [];

  for (const task of registry.values()) {
    const row = byKey.get(task.key);
    const enabled = enabledOverride.has(task.key)
      ? (enabledOverride.get(task.key) as boolean)
      : row
        ? Boolean(row.enabled)
        : true;
    views.push({
      id: task.key,
      key: task.key,
      name: task.name,
      description: task.description ?? null,
      scheduleLabel: task.scheduleLabel,
      intervalMs: task.intervalMs,
      tickDriven: task.intervalMs == null,
      enabled,
      lastRunAt: toIso(row?.last_run_at),
      lastStatus: row?.last_status ?? null,
      lastDurationMs:
        typeof row?.last_duration_ms === "number" ? row.last_duration_ms : null,
      lastError: row?.last_error ?? null,
    });
  }

  views.sort((a, b) => a.key.localeCompare(b.key));
  return views;
}

export async function setAutomationTaskEnabled(
  key: string,
  enabled: boolean,
  actor?: { userId?: string; organizationId?: string | null },
): Promise<AutomationTaskView> {
  const task = registry.get(key);
  if (!task) throw new AutomationTaskNotFoundError(key);

  await upsertTaskDefinition(task);
  await persistOpen("toggle-enabled", async () => {
    await query(
      `UPDATE automation_tasks SET enabled = $2, updated_at = NOW() WHERE key = $1`,
      [key, enabled],
    );
  });
  enabledOverride.set(key, enabled);

  if (actor?.userId) {
    await logActivity({
      userId: actor.userId,
      organizationId: actor.organizationId ?? null,
      eventType: enabled
        ? "automation.task_enabled"
        : "automation.task_disabled",
      entityType: "automation_task",
      entityId: key,
      message: `Automation task ${key} ${enabled ? "enabled" : "disabled"}`,
      status: "success",
      metadata: { key, enabled },
    });
  }

  const [view] = (await listAutomationTasks()).filter((item) => item.key === key);
  return (
    view ?? {
      id: key,
      key,
      name: task.name,
      description: task.description ?? null,
      scheduleLabel: task.scheduleLabel,
      intervalMs: task.intervalMs,
      tickDriven: task.intervalMs == null,
      enabled,
      lastRunAt: null,
      lastStatus: null,
      lastDurationMs: null,
      lastError: null,
    }
  );
}

export async function getAutomationRunHistory(
  key: string,
  limit = 50,
): Promise<AutomationRunView[]> {
  if (!registry.has(key)) throw new AutomationTaskNotFoundError(key);
  const capped = Math.max(1, Math.min(200, Number(limit) || 50));
  const rows = (await persistOpen("run-history", async () => {
    const result = await query(
      `SELECT r.id, t.key AS task_key, r.status, r.trigger, r.started_at,
              r.finished_at, r.duration_ms, r.error, r.meta
       FROM automation_task_runs r
       JOIN automation_tasks t ON t.id = r.task_id
       WHERE t.key = $1
       ORDER BY r.started_at DESC
       LIMIT $2`,
      [key, capped],
    );
    return (result.rows ?? []) as Array<{
      id: string;
      task_key: string;
      status: AutomationRunStatus;
      trigger: AutomationTrigger;
      started_at: unknown;
      finished_at: unknown;
      duration_ms: number | null;
      error: string | null;
      meta: Record<string, unknown> | string | null;
    }>;
  })) ?? [];

  return rows.map((row) => ({
    id: String(row.id),
    taskKey: row.task_key,
    status: row.status,
    trigger: row.trigger,
    startedAt: toIso(row.started_at) ?? new Date(0).toISOString(),
    finishedAt: toIso(row.finished_at),
    durationMs: typeof row.duration_ms === "number" ? row.duration_ms : null,
    error: row.error ?? null,
    meta:
      row.meta && typeof row.meta === "object"
        ? row.meta
        : row.meta
          ? (JSON.parse(String(row.meta)) as Record<string, unknown>)
          : {},
  }));
}

export async function pruneAutomationRunHistory(): Promise<{
  deletedOld: number;
  deletedOverflow: number;
}> {
  const old = await persistOpen("prune-old", async () => {
    const result = await query(
      `DELETE FROM automation_task_runs
       WHERE started_at < NOW() - INTERVAL '14 days'`,
    );
    return result.rowCount ?? 0;
  });
  const overflow = await persistOpen("prune-overflow", async () => {
    const result = await query(
      `DELETE FROM automation_task_runs
       WHERE id IN (
         SELECT id FROM (
           SELECT id,
                  ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY started_at DESC) AS rn
           FROM automation_task_runs
         ) ranked
         WHERE rn > $1
       )`,
      [RETENTION_PER_TASK],
    );
    return result.rowCount ?? 0;
  });
  return { deletedOld: old ?? 0, deletedOverflow: overflow ?? 0 };
}

export function isAutomationSchedulerRunning(): boolean {
  return schedulerRunning;
}

export function startAutomationScheduler(): void {
  if (schedulerRunning) return;
  schedulerRunning = true;

  for (const task of registry.values()) {
    if (task.intervalMs == null) continue;
    const existing = timers.get(task.key) ?? {};
    if (existing.interval) continue;

    if (task.initialDelayMs != null) {
      existing.initial = setTimeout(() => {
        void executeAutomationTask(task.key, { trigger: "initial" }).catch(
          (error) => {
            console.error(`Initial automation run failed (${task.key}):`, error);
          },
        );
      }, task.initialDelayMs);
    }

    existing.interval = setInterval(() => {
      void executeAutomationTask(task.key, { trigger: "scheduled" }).catch(
        (error) => {
          console.error(`Scheduled automation run failed (${task.key}):`, error);
        },
      );
    }, task.intervalMs);

    timers.set(task.key, existing);
  }

  console.log(
    `Automation catalog scheduler started (${[...timers.keys()].length} timed tasks)`,
  );
}

export function stopAutomationScheduler(): void {
  for (const handle of timers.values()) {
    if (handle.interval) clearInterval(handle.interval);
    if (handle.initial) clearTimeout(handle.initial);
  }
  timers.clear();
  schedulerRunning = false;
}

export async function selfTestAutomationCatalog(): Promise<AutomationSelfTestResult> {
  const checks: AutomationSelfTestCheck[] = [];

  checks.push({
    name: "registry",
    ok: registry.size > 0,
    detail: `${registry.size} registered task(s)`,
  });

  const tasksTable = await persistOpen("self-test-tasks", async () => {
    await query("SELECT 1 FROM automation_tasks LIMIT 1");
    return true;
  });
  checks.push({
    name: "automation_tasks",
    ok: tasksTable === true,
    detail: tasksTable === true ? "reachable" : "missing or unreachable",
  });

  const runsTable = await persistOpen("self-test-runs", async () => {
    await query("SELECT 1 FROM automation_task_runs LIMIT 1");
    return true;
  });
  checks.push({
    name: "automation_task_runs",
    ok: runsTable === true,
    detail: runsTable === true ? "reachable" : "missing or unreachable",
  });

  if (!registry.has("automation.self_test")) {
    registerAutomationTask({
      key: "automation.self_test",
      name: "Catalog self-test",
      description: "No-op probe used by Admin → Automation self-test.",
      scheduleLabel: "on demand",
      intervalMs: null,
      run: async () => ({ ok: true }),
    });
  }

  try {
    await executeAutomationTask("automation.self_test", {
      trigger: "self_test",
      bypassEnabled: true,
    });
    checks.push({ name: "execute", ok: true, detail: "no-op task recorded" });
  } catch (error) {
    checks.push({
      name: "execute",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  checks.push({
    name: "scheduler",
    ok: true,
    detail: schedulerRunning
      ? "timers running"
      : "idle (STARTUP_SIDE_EFFECTS_ENABLED gates timers)",
  });

  return {
    ok: checks.every((check) => check.ok),
    checks,
    schedulerRunning,
  };
}

export function __resetAutomationRegistryForTests(): void {
  stopAutomationScheduler();
  registry.clear();
  enabledOverride.clear();
  billingLockDepth = 0;
  lastPersistWarnAt = 0;
}
