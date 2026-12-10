import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

type TaskRow = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  schedule_label: string;
  interval_ms: number | null;
  enabled: boolean;
  last_run_at: Date | null;
  last_status: string | null;
  last_duration_ms: number | null;
  last_error: string | null;
};

type RunRow = {
  id: string;
  task_id: string;
  status: string;
  trigger: string;
  started_at: Date;
  finished_at: Date | null;
  duration_ms: number | null;
  error: string | null;
  meta: Record<string, unknown>;
};

const { mockedQuery, mockedGetDbClient, mockedLogActivity } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedGetDbClient: vi.fn(),
  mockedLogActivity: vi.fn(),
}));

vi.mock("../../api/lib/database.js", () => ({
  query: mockedQuery,
  getDbClient: mockedGetDbClient,
}));

vi.mock("../../api/services/activityLogger.js", () => ({
  logActivity: mockedLogActivity,
}));

import {
  BILLING_TICK_ADVISORY_LOCK_KEY,
  __resetAutomationRegistryForTests,
  executeAutomationTask,
  getAutomationRunHistory,
  listAutomationTasks,
  pruneAutomationRunHistory,
  registerAutomationTask,
  runAutomationTaskNow,
  selfTestAutomationCatalog,
  setAutomationTaskEnabled,
  startAutomationScheduler,
  stopAutomationScheduler,
} from "../../api/services/automationService.js";
import { logActivity } from "../../api/services/activityLogger.js";

const queryMock = mockedQuery as Mock;
const getDbClientMock = mockedGetDbClient as Mock;
const logActivityMock = mockedLogActivity as Mock;

const tasks = new Map<string, TaskRow>();
const runs = new Map<string, RunRow>();
let persistShouldFail = false;
let lockAcquired = true;
let runSeq = 0;

function compact(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

function handleQuery(text: string, params: unknown[] = []) {
  if (persistShouldFail) {
    throw new Error("automation tables missing");
  }
  const sql = compact(text);

  if (sql.startsWith("INSERT INTO automation_tasks")) {
    const key = String(params[0]);
    const existing = tasks.get(key);
    if (existing) {
      existing.name = String(params[1]);
      existing.description = (params[2] as string | null) ?? null;
      existing.schedule_label = String(params[3]);
      existing.interval_ms = (params[4] as number | null) ?? null;
      return { rows: [{ id: existing.id, enabled: existing.enabled }], rowCount: 1 };
    }
    const row: TaskRow = {
      id: `id-${key}`,
      key,
      name: String(params[1]),
      description: (params[2] as string | null) ?? null,
      schedule_label: String(params[3]),
      interval_ms: (params[4] as number | null) ?? null,
      enabled: true,
      last_run_at: null,
      last_status: null,
      last_duration_ms: null,
      last_error: null,
    };
    tasks.set(key, row);
    return { rows: [{ id: row.id, enabled: row.enabled }], rowCount: 1 };
  }

  if (sql.startsWith("SELECT enabled FROM automation_tasks")) {
    const row = tasks.get(String(params[0]));
    return { rows: row ? [{ enabled: row.enabled }] : [] };
  }

  if (sql.startsWith("UPDATE automation_tasks SET enabled")) {
    const row = tasks.get(String(params[0]));
    if (row) row.enabled = Boolean(params[1]);
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE automation_tasks SET last_run_at = NOW(), last_status = 'running'")) {
    const row = [...tasks.values()].find((item) => item.id === params[0]);
    if (row) {
      row.last_run_at = new Date();
      row.last_status = "running";
      row.last_error = null;
    }
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  if (sql.startsWith("UPDATE automation_tasks SET last_run_at = NOW()")) {
    const row = [...tasks.values()].find((item) => item.id === params[0]);
    if (row) {
      row.last_run_at = new Date();
      row.last_status = String(params[1]);
      row.last_duration_ms = (params[2] as number | null) ?? null;
      row.last_error = (params[3] as string | null) ?? null;
    }
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  if (sql.startsWith("INSERT INTO automation_task_runs")) {
    runSeq += 1;
    const id = `run-${runSeq}`;
    const row: RunRow = {
      id,
      task_id: String(params[0]),
      status: "running",
      trigger: String(params[1]),
      started_at: new Date(),
      finished_at: null,
      duration_ms: null,
      error: null,
      meta: typeof params[2] === "string" ? JSON.parse(String(params[2])) : {},
    };
    runs.set(id, row);
    return { rows: [{ id }], rowCount: 1 };
  }

  if (sql.startsWith("UPDATE automation_task_runs")) {
    const row = runs.get(String(params[0]));
    if (row) {
      row.status = String(params[1]);
      row.finished_at = new Date();
      row.duration_ms = (params[2] as number | null) ?? null;
      row.error = (params[3] as string | null) ?? null;
    }
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  if (sql.includes("FROM automation_task_runs r")) {
    const key = String(params[0]);
    const limit = Number(params[1] ?? 50);
    const task = tasks.get(key);
    const list = [...runs.values()]
      .filter((row) => row.task_id === task?.id)
      .sort((a, b) => b.started_at.getTime() - a.started_at.getTime())
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        task_key: key,
        status: row.status,
        trigger: row.trigger,
        started_at: row.started_at,
        finished_at: row.finished_at,
        duration_ms: row.duration_ms,
        error: row.error,
        meta: row.meta,
      }));
    return { rows: list };
  }

  if (sql.startsWith("SELECT key, id, enabled")) {
    return { rows: [...tasks.values()] };
  }

  if (sql.includes("SELECT 1 FROM automation_tasks")) {
    return { rows: [{ "?column?": 1 }] };
  }
  if (sql.includes("SELECT 1 FROM automation_task_runs")) {
    return { rows: [{ "?column?": 1 }] };
  }

  if (sql.startsWith("DELETE FROM automation_task_runs WHERE started_at")) {
    let deleted = 0;
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    for (const [id, row] of runs) {
      if (row.started_at.getTime() < cutoff) {
        runs.delete(id);
        deleted += 1;
      }
    }
    return { rows: [], rowCount: deleted };
  }

  if (sql.startsWith("DELETE FROM automation_task_runs WHERE id IN")) {
    const byTask = new Map<string, RunRow[]>();
    for (const row of runs.values()) {
      const list = byTask.get(row.task_id) ?? [];
      list.push(row);
      byTask.set(row.task_id, list);
    }
    let deleted = 0;
    for (const list of byTask.values()) {
      list
        .sort((a, b) => b.started_at.getTime() - a.started_at.getTime())
        .slice(1000)
        .forEach((row) => {
          runs.delete(row.id);
          deleted += 1;
        });
    }
    return { rows: [], rowCount: deleted };
  }

  return { rows: [], rowCount: 0 };
}

function stubLockClient() {
  const clientQuery = vi.fn(async (text: string) => {
    if (String(text).includes("pg_try_advisory_lock")) {
      return { rows: [{ acquired: lockAcquired }] };
    }
    return { rows: [{ unlocked: true }] };
  });
  const release = vi.fn();
  getDbClientMock.mockResolvedValue({ query: clientQuery, release });
  return { clientQuery, release };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  __resetAutomationRegistryForTests();
  tasks.clear();
  runs.clear();
  persistShouldFail = false;
  lockAcquired = true;
  runSeq = 0;
  queryMock.mockReset();
  getDbClientMock.mockReset();
  logActivityMock.mockReset();
  logActivityMock.mockResolvedValue(undefined);
  queryMock.mockImplementation(handleQuery);
  stubLockClient();
});

afterEach(() => {
  __resetAutomationRegistryForTests();
  vi.useRealTimers();
});

function registerSample(
  overrides: Partial<Parameters<typeof registerAutomationTask>[0]> = {},
) {
  const run = vi.fn().mockResolvedValue({ ok: true });
  registerAutomationTask({
    key: "test.sample",
    name: "Sample task",
    description: "unit",
    scheduleLabel: "every 1 minute",
    intervalMs: 60_000,
    run,
    ...overrides,
  });
  return run;
}

describe("registerAutomationTask", () => {
  it("upserts definition rows without overwriting enabled", async () => {
    registerSample();
    await flush();
    await setAutomationTaskEnabled("test.sample", false);
    registerSample({ name: "Renamed" });
    await flush();

    const upsertSql = queryMock.mock.calls
      .map((call) => compact(String(call[0])))
      .find((sql) => sql.includes("ON CONFLICT (key) DO UPDATE"));
    expect(upsertSql).toBeTruthy();
    expect(upsertSql).not.toMatch(/enabled = EXCLUDED.enabled/);

    const listed = await listAutomationTasks();
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe("Renamed");
    expect(listed[0].enabled).toBe(false);
    expect(tasks.get("test.sample")?.enabled).toBe(false);
  });

  it("treats duplicate registration as an in-place replace", async () => {
    registerSample();
    registerSample({ name: "Second", description: "replaced" });
    await flush();
    const listed = await listAutomationTasks();
    expect(listed).toHaveLength(1);
    expect(listed[0].description).toBe("replaced");
  });
});

describe("executeAutomationTask", () => {
  it("records a success run", async () => {
    const run = registerSample();
    const result = await executeAutomationTask("test.sample");
    expect(run).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("success");
    expect(result.skipped).toBe(false);
    expect([...runs.values()][0]?.status).toBe("success");
    expect(tasks.get("test.sample")?.last_status).toBe("success");
  });

  it("records an error run and rethrows", async () => {
    registerSample({
      run: vi.fn().mockRejectedValue(new Error("boom")),
    });
    await expect(executeAutomationTask("test.sample")).rejects.toThrow("boom");
    expect([...runs.values()][0]?.status).toBe("error");
    expect([...runs.values()][0]?.error).toBe("boom");
  });

  it("records skipped when the advisory lock is held elsewhere", async () => {
    lockAcquired = false;
    stubLockClient();
    const run = registerSample({
      advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    });
    const result = await executeAutomationTask("test.sample");
    expect(run).not.toHaveBeenCalled();
    expect(result.status).toBe("skipped");
    expect([...runs.values()][0]?.status).toBe("skipped");
  });

  it("does not insert a run row when the task is paused", async () => {
    const run = registerSample();
    await setAutomationTaskEnabled("test.sample", false);
    const result = await executeAutomationTask("test.sample");
    expect(result.skipped).toBe(true);
    expect(run).not.toHaveBeenCalled();
    expect(runs.size).toBe(0);
  });

  it("still executes when persist is fail-open", async () => {
    const run = registerSample();
    persistShouldFail = true;
    const result = await executeAutomationTask("test.sample");
    expect(run).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("success");
  });
});

describe("runAutomationTaskNow", () => {
  it("bypasses pause and returns a running row", async () => {
    const run = registerSample();
    await setAutomationTaskEnabled("test.sample", false);
    const view = await runAutomationTaskNow("test.sample", {
      userId: "11111111-1111-1111-1111-111111111111",
    });
    expect(view.status).toBe("running");
    expect(view.trigger).toBe("manual");
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "automation.task_run",
        entityId: "test.sample",
      }),
    );
  });
});

describe("advisory lock", () => {
  it("re-enters the billing lock for tick-driven children", async () => {
    const childRun = vi.fn().mockResolvedValue(undefined);
    const { clientQuery, release } = stubLockClient();

    registerAutomationTask({
      key: "billing.child",
      name: "Child",
      scheduleLabel: "tick-driven",
      intervalMs: null,
      advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
      run: childRun,
    });
    registerAutomationTask({
      key: "billing.parent",
      name: "Parent",
      scheduleLabel: "hourly",
      intervalMs: 3600000,
      advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
      run: async () => {
        await executeAutomationTask("billing.child", { trigger: "scheduled" });
      },
    });

    await executeAutomationTask("billing.parent");
    expect(childRun).toHaveBeenCalledTimes(1);
    expect(getDbClientMock).toHaveBeenCalledTimes(1);
    expect(String(clientQuery.mock.calls[0][0])).toMatch(/pg_try_advisory_lock/);
    expect(String(clientQuery.mock.calls[1][0])).toMatch(/pg_advisory_unlock/);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("releases the lock when work throws", async () => {
    const { clientQuery, release } = stubLockClient();
    registerSample({
      advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
      run: vi.fn().mockRejectedValue(new Error("tick failed")),
    });
    await expect(executeAutomationTask("test.sample")).rejects.toThrow("tick failed");
    expect(String(clientQuery.mock.calls.at(-1)?.[0])).toMatch(/pg_advisory_unlock/);
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("admin controls", () => {
  it("toggles enabled and writes an activity log", async () => {
    registerSample();
    const updated = await setAutomationTaskEnabled("test.sample", false, {
      userId: "11111111-1111-1111-1111-111111111111",
      organizationId: null,
    });
    expect(updated.enabled).toBe(false);
    expect(logActivityMock).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "automation.task_disabled",
        metadata: { key: "test.sample", enabled: false },
      }),
    );
  });

  it("maps list + history views", async () => {
    registerSample();
    await executeAutomationTask("test.sample", { trigger: "initial" });
    const listed = await listAutomationTasks();
    expect(listed[0]).toMatchObject({
      key: "test.sample",
      tickDriven: false,
      lastStatus: "success",
    });
    const history = await getAutomationRunHistory("test.sample", 10);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      taskKey: "test.sample",
      status: "success",
      trigger: "initial",
    });
  });
});

describe("scheduler", () => {
  it("starts and stops timers for interval tasks", async () => {
    vi.useFakeTimers();
    const run = registerSample({ intervalMs: 1000, initialDelayMs: undefined });
    startAutomationScheduler();
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
    stopAutomationScheduler();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not allocate a timer for tick-driven tasks", async () => {
    vi.useFakeTimers();
    const run = registerSample({ intervalMs: null, scheduleLabel: "tick-driven" });
    startAutomationScheduler();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).not.toHaveBeenCalled();
    stopAutomationScheduler();
  });
});

describe("self-test and prune", () => {
  it("reports catalog health", async () => {
    registerSample();
    const result = await selfTestAutomationCatalog();
    expect(result.ok).toBe(true);
    expect(result.checks.map((check) => check.name)).toEqual(
      expect.arrayContaining([
        "registry",
        "automation_tasks",
        "automation_task_runs",
        "execute",
        "scheduler",
      ]),
    );
    expect(result.schedulerRunning).toBe(false);
  });

  it("prunes run history with retention SQL", async () => {
    registerSample();
    await executeAutomationTask("test.sample");
    await pruneAutomationRunHistory();
    const pruneSql = queryMock.mock.calls.map((call) => compact(String(call[0])));
    expect(pruneSql.some((sql) => sql.includes("INTERVAL '14 days'"))).toBe(true);
    expect(pruneSql.some((sql) => sql.includes("ROW_NUMBER()"))).toBe(true);
  });
});
