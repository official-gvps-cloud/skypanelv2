import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { Clock, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { Field, FieldContent, FieldDescription, FieldTitle } from "@/components/ui/field";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

import CronJobDialog from "./CronJobDialog";
import { describeCronSchedule, isBuilderCompatible, parseCronExpr } from "./cronUtils";

// Enhance crontab item: either a scheduled command or a NAME=value variable line.
// Variables are real crontab entries (see repo-docs/enhance-oas3-api.yaml,
// CrontabFullListing) but are not surfaced in this UI — they are preserved
// unchanged on every save by round-tripping the full items array.
interface CronItem {
  cronCmd?: {
    lineNumber: number;
    expr: string;
  };
  variable?: {
    lineNumber: number;
    key: string;
    val: string;
  };
}

interface CronTabProps {
  subscriptionId: string;
}

function getNextLineNumber(items: CronItem[]) {
  return (
    items.reduce(
      (max, item) => Math.max(max, item.cronCmd?.lineNumber ?? 0, item.variable?.lineNumber ?? 0),
      0,
    ) + 1
  );
}

export default function CronTab({ subscriptionId }: CronTabProps) {
  const [items, setItems] = useState<CronItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Whether the website can edit its own crontab from inside the container.
  // Independent of the panel's control-plane crontab API above.
  const [cronEnabled, setCronEnabled] = useState(true);
  const [togglingCron, setTogglingCron] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<{ expr: string; lineNumber: number } | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!subscriptionId) return;
    setRefreshing(true);
    setError(null);
    // Fetch the crontab and the toggle in parallel. The toggle is non-fatal —
    // a failure leaves it at its default so the jobs table still loads.
    const [cronTabRes, enabledRes] = await Promise.allSettled([
      apiClient.get<{ items?: CronItem[] }>(`/hosting/cron/${subscriptionId}/crontab`),
      apiClient.get<{ enabled?: boolean }>(`/hosting/cron/${subscriptionId}/container-cron-enabled`),
    ]);
    if (cronTabRes.status === "fulfilled") {
      setItems(cronTabRes.value.items ?? []);
    } else {
      setError(cronTabRes.reason instanceof Error ? cronTabRes.reason.message : "Failed to load cron jobs");
    }
    if (enabledRes.status === "fulfilled") {
      setCronEnabled(enabledRes.value?.enabled !== false);
    }
    setLoading(false);
    setRefreshing(false);
  }, [subscriptionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const cronEntries = useMemo(
    () =>
      items
        .filter((item): item is { cronCmd: NonNullable<CronItem["cronCmd"]> } => Boolean(item.cronCmd))
        .map((item) => {
          const { lineNumber, expr } = item.cronCmd;
          const parsed = parseCronExpr(expr);
          const builderCompatible = isBuilderCompatible(expr);
          return {
            lineNumber,
            expr,
            builderCompatible,
            command: parsed?.command ?? null,
            scheduleLabel: parsed ? describeCronSchedule(parsed.schedule) : null,
            scheduleValue: parsed
              ? [
                  parsed.schedule.minute,
                  parsed.schedule.hour,
                  parsed.schedule.dayOfMonth,
                  parsed.schedule.month,
                  parsed.schedule.dayOfWeek,
                ].join(" ")
              : expr,
          };
        }),
    [items],
  );

  const saveCrontab = async (updated: CronItem[]) => {
    if (!subscriptionId) return;
    setSaving(true);
    try {
      const work = apiClient.patch(`/hosting/cron/${subscriptionId}/crontab`, { items: updated });
      toast.promise(work, {
        loading: "Saving crontab…",
        success: "Crontab updated",
        error: (e: any) => e?.message || "Failed to update crontab",
      });
      await work;
      setItems(updated);
      setDialogOpen(false);
      setEditing(null);
    } catch {
      // error already toasted by promise helper
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const handleEdit = (lineNumber: number, expr: string) => {
    setEditing({ lineNumber, expr });
    setDialogOpen(true);
  };

  const handleSave = async (expr: string) => {
    const trimmed = expr.trim();
    const updated = [...items];

    if (editing) {
      const index = updated.findIndex((item) => item.cronCmd?.lineNumber === editing.lineNumber);
      if (index >= 0) {
        updated[index] = { cronCmd: { lineNumber: editing.lineNumber, expr: trimmed } };
      }
    } else {
      updated.push({ cronCmd: { lineNumber: getNextLineNumber(updated), expr: trimmed } });
    }

    await saveCrontab(updated);
  };

  const handleDelete = async (lineNumber: number) => {
    if (!confirm("Delete this cron job?")) return;
    await saveCrontab(items.filter((item) => item.cronCmd?.lineNumber !== lineNumber));
  };

  const handleClearAll = async () => {
    if (!confirm("Delete ALL cron jobs?")) return;
    // Drop every command but keep variable lines untouched.
    await saveCrontab(items.filter((item) => !item.cronCmd));
  };

  const handleToggleCronEnabled = async (next: boolean) => {
    if (!subscriptionId) return;
    setTogglingCron(true);
    try {
      await apiClient.put(`/hosting/cron/${subscriptionId}/container-cron-enabled`, {
        enabled: next,
      });
      setCronEnabled(next);
      toast.short(next ? "In-container crontab editing enabled" : "In-container crontab editing disabled");
    } catch (err) {
      toast.errorDescribed("Failed to update container cron setting", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setTogglingCron(false);
    }
  };

  if (loading) {
    return (
      <TerminalPanel title="Cron Jobs" prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading cron jobs...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title="Cron Jobs" prompt="$">
        <div className="px-6 py-8 text-center">
          <p className="mb-3 text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="mr-1.5 h-3 w-3" />Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  return (
    <div className="space-y-6">
      <TerminalPanel title="Cron Jobs" prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            <Clock className="h-3.5 w-3.5 text-primary" />
            Scheduled tasks for this website.
          </p>
          <div className="flex items-center gap-2">
            {cronEntries.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={handleClearAll}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="mr-1.5 h-3 w-3" />Clear All
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
              <RefreshCw className={cn("mr-1.5 h-3 w-3", refreshing && "animate-spin")} />Refresh
            </Button>
            <Button size="sm" onClick={handleAdd}>
              <Plus className="mr-1 h-4 w-4" />Add Job
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>Allow in-container crontab editing</FieldTitle>
              <FieldDescription className="text-xs">
                When on, this website can modify its own crontab from inside the container. The panel can manage the crontab regardless of this setting.
              </FieldDescription>
            </FieldContent>
            <Switch
              checked={cronEnabled}
              onCheckedChange={handleToggleCronEnabled}
              disabled={togglingCron}
              aria-label="Allow in-container crontab editing"
            />
          </Field>
        </div>

        <div className="p-4 sm:p-5">
          {cronEntries.length === 0 ? (
            <div className="py-8 text-center">
              <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
                <Clock className="size-5 text-primary" />
              </IconStack>
              <p className="text-sm text-muted-foreground">No scheduled tasks yet.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add one — pick how often it should run, then what command to run.
              </p>
            </div>
          ) : (
            <div className="overflow-auto">
              <Table className="w-full table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[34%]">When</TableHead>
                    <TableHead>Command</TableHead>
                    <TableHead className="w-[11rem] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cronEntries.map((entry) => (
                    <TableRow key={entry.lineNumber}>
                      <TableCell className="align-top whitespace-normal">
                        <div className="space-y-1">
                          <div className="text-sm font-medium">
                            {entry.scheduleLabel ?? "Raw cron line"}
                          </div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {entry.scheduleValue}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="min-w-0 align-top whitespace-normal break-all font-mono text-xs">
                        {entry.command ?? (
                          <span className="text-muted-foreground">
                            No command — set one to run this job
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="align-top text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleEdit(entry.lineNumber, entry.expr)}
                            disabled={!entry.builderCompatible}
                            title={
                              entry.builderCompatible
                                ? "Edit"
                                : "Builder can't edit this schedule — delete and recreate"
                            }
                          >
                            <Pencil className="mr-1 h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => handleDelete(entry.lineNumber)}
                          >
                            <Trash2 className="mr-1 h-3.5 w-3.5" />
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </TerminalPanel>

      <CronJobDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialExpr={editing?.expr ?? null}
        onSave={handleSave}
        saving={saving}
      />
    </div>
  );
}
