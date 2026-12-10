/**
 * `/admin/operations/automation` — panel cron catalog: pause, run now, history, self-test.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { CalendarClock, History, Loader2, Play, RefreshCw, ShieldCheck } from "lucide-react";

import { AdminPage } from "@/components/admin/AdminPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";

type RunStatus = "running" | "success" | "skipped" | "error";

interface AutomationTask {
  id: string;
  key: string;
  name: string;
  description: string | null;
  scheduleLabel: string;
  intervalMs: number | null;
  tickDriven: boolean;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: RunStatus | null;
  lastDurationMs: number | null;
  lastError: string | null;
}

interface AutomationRun {
  id: string;
  taskKey: string;
  status: RunStatus;
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  error: string | null;
  meta: Record<string, unknown>;
}

interface TasksResponse {
  tasks: AutomationTask[];
  schedulerRunning: boolean;
}

interface SelfTestResult {
  ok: boolean;
  schedulerRunning: boolean;
  checks: Array<{ name: string; ok: boolean; detail?: string }>;
}

const EMPTY_TASKS: AutomationTask[] = [];
const EMPTY_RUNS: AutomationRun[] = [];

function statusBadge(status: RunStatus | null) {
  if (!status) return <Badge variant="outline">never</Badge>;
  if (status === "success") return <Badge variant="ok">success</Badge>;
  if (status === "error") return <Badge variant="fail">error</Badge>;
  if (status === "running") return <Badge variant="busy">running</Badge>;
  return <Badge variant="secondary">skipped</Badge>;
}

function formatDuration(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "never";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "never";
  return formatDistanceToNow(at, { addSuffix: true });
}

export function AdminAutomationSection() {
  const [tasks, setTasks] = useState<AutomationTask[]>(EMPTY_TASKS);
  const [schedulerRunning, setSchedulerRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [selfTesting, setSelfTesting] = useState(false);
  const [historyKey, setHistoryKey] = useState<string | null>(null);
  const [historyRuns, setHistoryRuns] = useState<AutomationRun[]>(EMPTY_RUNS);
  const [historyLoading, setHistoryLoading] = useState(false);
  const refreshTimers = useRef<number[]>([]);

  const taskList = useMemo(() => tasks, [tasks]);

  const counts = useMemo(() => {
    const total = taskList.length;
    const enabled = taskList.filter((task) => task.enabled).length;
    const errors = taskList.filter((task) => task.lastStatus === "error").length;
    return { total, enabled, paused: total - enabled, errors };
  }, [taskList]);

  const loadTasks = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiClient.get<TasksResponse>("/api/admin/automation/tasks");
      setTasks(Array.isArray(data?.tasks) ? data.tasks : EMPTY_TASKS);
      setSchedulerRunning(Boolean(data?.schedulerRunning));
    } catch (error) {
      if (!silent) {
        toast.error(error instanceof Error ? error.message : "Failed to load automation tasks");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
    const id = window.setInterval(() => {
      void loadTasks(true);
    }, 30_000);
    return () => {
      window.clearInterval(id);
      for (const timer of refreshTimers.current) window.clearTimeout(timer);
      refreshTimers.current = [];
    };
  }, [loadTasks]);

  const scheduleFollowupRefresh = useCallback(() => {
    const first = window.setTimeout(() => void loadTasks(true), 2500);
    const second = window.setTimeout(() => void loadTasks(true), 9000);
    refreshTimers.current.push(first, second);
  }, [loadTasks]);

  const toggleTask = async (task: AutomationTask, enabled: boolean) => {
    setBusyKey(task.key);
    try {
      const data = await apiClient.post<{ task: AutomationTask }>(
        `/api/admin/automation/tasks/${encodeURIComponent(task.key)}/toggle`,
        { enabled },
      );
      if (data?.task) {
        setTasks((current) =>
          current.map((row) => (row.key === task.key ? data.task : row)),
        );
      } else {
        await loadTasks(true);
      }
      toast.success(enabled ? `${task.name} resumed` : `${task.name} paused`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update task");
    } finally {
      setBusyKey(null);
    }
  };

  const runNow = async (task: AutomationTask) => {
    setBusyKey(task.key);
    try {
      await apiClient.post(
        `/api/admin/automation/tasks/${encodeURIComponent(task.key)}/run`,
      );
      toast.success(`Queued ${task.name}`);
      scheduleFollowupRefresh();
      await loadTasks(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to run task");
    } finally {
      setBusyKey(null);
    }
  };

  const openHistory = async (task: AutomationTask) => {
    setHistoryKey(task.key);
    setHistoryLoading(true);
    try {
      const data = await apiClient.get<{ runs: AutomationRun[] }>(
        `/api/admin/automation/tasks/${encodeURIComponent(task.key)}/runs?limit=50`,
      );
      setHistoryRuns(Array.isArray(data?.runs) ? data.runs : EMPTY_RUNS);
    } catch (error) {
      setHistoryRuns(EMPTY_RUNS);
      toast.error(error instanceof Error ? error.message : "Failed to load run history");
    } finally {
      setHistoryLoading(false);
    }
  };

  const runSelfTest = async () => {
    setSelfTesting(true);
    try {
      const result = await apiClient.post<SelfTestResult>("/api/admin/automation/self-test");
      if (result?.ok) {
        toast.success("Automation catalog self-test passed");
      } else {
        const failed = (result?.checks ?? [])
          .filter((check) => !check.ok)
          .map((check) => check.name)
          .join(", ");
        toast.error(failed ? `Self-test failed: ${failed}` : "Self-test failed");
      }
      await loadTasks(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Self-test failed");
    } finally {
      setSelfTesting(false);
    }
  };

  const historyTask = taskList.find((task) => task.key === historyKey) ?? null;

  return (
    <AdminPage
      description="Every panel cron is a named, pausable task with recorded run history. Pausing the hourly billing tick pauses the whole billing batch; each sub-task can also be paused on its own. Manual Run now still executes a paused task."
      toolbar={
        <>
          <Badge variant="outline">{counts.total} tasks</Badge>
          <Badge variant="ok">{counts.enabled} enabled</Badge>
          <Badge variant="secondary">{counts.paused} paused</Badge>
          <Badge variant={counts.errors ? "fail" : "outline"}>{counts.errors} errors</Badge>
          {!schedulerRunning ? (
            <Badge variant="warning">timers idle (safe-dev)</Badge>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadTasks()}
              disabled={loading}
            >
              <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void runSelfTest()}
              disabled={selfTesting}
            >
              {selfTesting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Self-test
            </Button>
          </div>
        </>
      }
    >
      <div className="overflow-hidden border border-border border-l-2 border-l-primary/40 bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[72px]">Enabled</TableHead>
              <TableHead>Task</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead>Last run</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && taskList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-sm text-muted-foreground">
                  Loading automation catalog…
                </TableCell>
              </TableRow>
            ) : null}
            {!loading && taskList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-sm text-muted-foreground">
                  No automation tasks are registered. Restart the API so boot can populate the catalog.
                </TableCell>
              </TableRow>
            ) : null}
            {taskList.map((task) => (
              <TableRow key={task.key}>
                <TableCell>
                  <Switch
                    size="sm"
                    checked={task.enabled}
                    disabled={busyKey === task.key}
                    onCheckedChange={(enabled) => void toggleTask(task, enabled)}
                    aria-label={`${task.enabled ? "Pause" : "Resume"} ${task.name}`}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{task.name}</span>
                      {statusBadge(task.lastStatus)}
                      {task.tickDriven ? (
                        <Badge variant="outline">tick-driven</Badge>
                      ) : null}
                    </div>
                    <code className="text-xs text-muted-foreground">{task.key}</code>
                    {task.description ? (
                      <p className="max-w-xl text-sm text-muted-foreground">{task.description}</p>
                    ) : null}
                    {task.lastError ? (
                      <p className="max-w-xl text-xs text-destructive">{task.lastError}</p>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {task.scheduleLabel}
                </TableCell>
                <TableCell className="text-sm">
                  <div>{formatWhen(task.lastRunAt)}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatDuration(task.lastDurationMs)}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyKey === task.key}
                      onClick={() => void runNow(task)}
                    >
                      {busyKey === task.key ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                      Run now
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void openHistory(task)}
                    >
                      <History className="h-4 w-4" />
                      History
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Sheet
        open={Boolean(historyKey)}
        onOpenChange={(open) => {
          if (!open) {
            setHistoryKey(null);
            setHistoryRuns(EMPTY_RUNS);
          }
        }}
      >
        <SheetContent side="right" className="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4" />
              {historyTask?.name ?? "Run history"}
            </SheetTitle>
            <SheetDescription>
              {historyTask
                ? `Recent runs for ${historyTask.key}. Newest first.`
                : "Recent automation runs."}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-3 overflow-y-auto p-4">
            {historyLoading ? (
              <p className="text-sm text-muted-foreground">Loading runs…</p>
            ) : null}
            {!historyLoading && historyRuns.length === 0 ? (
              <p className="text-sm text-muted-foreground">No runs recorded yet.</p>
            ) : null}
            {historyRuns.map((run) => (
              <div key={run.id} className="border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  {statusBadge(run.status)}
                  <Badge variant="outline">{run.trigger}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {formatDuration(run.durationMs)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatWhen(run.startedAt)}
                </p>
                {run.error ? (
                  <p className="mt-2 text-xs text-destructive">{run.error}</p>
                ) : null}
                {run.meta && Object.keys(run.meta).length > 0 ? (
                  <pre className="mt-2 overflow-x-auto text-xs text-muted-foreground">
                    {JSON.stringify(run.meta, null, 2)}
                  </pre>
                ) : null}
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </AdminPage>
  );
}

export default AdminAutomationSection;
