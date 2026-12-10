import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platformKeys, usePlatformServerBackups } from "@/hooks/usePlatform";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const BACKUP_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BACKUP_WINDOWS = ["W0", "W2", "W4", "W6", "W8", "W10", "W12", "W14", "W16", "W18", "W20", "W22"];

function formatBackupDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

export default function AppServerBackupsTab({ server }: { server: any }) {
  const qc = useQueryClient();
  const { formatPrice } = useMoneyFormat();
  const { data, isLoading, isError, error } = usePlatformServerBackups(server.id);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [day, setDay] = useState("");
  const [window_, setWindow_] = useState("");
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [snapshotting, setSnapshotting] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<{ id: number; label: string } | null>(null);
  const [restoring, setRestoring] = useState(false);

  const enabled = Boolean(data?.enabled);
  const backupPriceMonthly = Number(data?.backupPriceMonthly || 0);
  const schedule = data?.schedule ?? null;

  useEffect(() => {
    if (schedule && !scheduleDirty) {
      setDay(schedule.day || "");
      setWindow_(schedule.window || "");
    }
  }, [schedule, scheduleDirty]);

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: platformKeys.backups(server.id) }),
      qc.invalidateQueries({ queryKey: platformKeys.server(server.id) }),
      qc.invalidateQueries({ queryKey: platformKeys.servers() }),
    ]);
  };

  const enable = async () => {
    if (switching) return;
    setSwitching(true);
    try {
      const result = (await apiClient.post(`/platform/servers/${server.id}/backups/enable`, {})) as {
        charged?: number;
      };
      toast.success(
        typeof result?.charged === "number" && result.charged > 0
          ? `Backups enabled — charged ${formatPrice(result.charged)} for the rest of this period`
          : "Backups enabled",
      );
      await invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to enable backups");
    } finally {
      setSwitching(false);
    }
  };

  const disable = async () => {
    if (switching) return;
    setSwitching(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/backups/disable`, {});
      toast.info("Backups disabled — no refund; the next renewal bills the plan only");
      setConfirmDisable(false);
      await invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to disable backups");
    } finally {
      setSwitching(false);
    }
  };

  const switchBlocked = !["ready", "degraded", "stopped"].includes(server.status);
  const snapshotStatus = String(data?.snapshotInProgress?.status || data?.snapshot?.status || "");
  const snapshotInFlight = Boolean(data?.snapshotInProgress)
    || snapshotStatus === "pending"
    || snapshotStatus === "running"
    || snapshotStatus === "needsPostProcessing";

  const saveSchedule = async () => {
    if (!day || !window_ || savingSchedule) return;
    setSavingSchedule(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/backups/schedule`, { day, window: window_ });
      toast.success("Backup schedule saved");
      setScheduleDirty(false);
      await invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save schedule");
    } finally {
      setSavingSchedule(false);
    }
  };

  const takeSnapshot = async () => {
    if (snapshotting || snapshotInFlight) return;
    setSnapshotting(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/backups/snapshot`, {
        label: snapshotLabel.trim() || undefined,
      });
      toast.success("Snapshot started — it appears below when finished");
      setSnapshotLabel("");
      setSnapshotting(false);
      void invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to start snapshot");
      setSnapshotting(false);
    }
  };

  const restore = async () => {
    if (!restoreTarget || restoring) return;
    setRestoring(true);
    try {
      await apiClient.post(`/platform/servers/${server.id}/backups/${restoreTarget.id}/restore`, {
        overwrite: true,
      });
      toast.warning("Restore started — the server reboots when it finishes");
      setRestoreTarget(null);
      await invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore backup");
    } finally {
      setRestoring(false);
    }
  };

  const backupRows = [
    ...(data?.automatic ?? []).map((b: any) => ({ ...b, kind: "Automatic" })),
    ...(data?.snapshotInProgress ? [{ ...data.snapshotInProgress, kind: "Snapshot" }] : []),
    ...(data?.snapshot && data.snapshot.id !== data?.snapshotInProgress?.id
      ? [{ ...data.snapshot, kind: "Snapshot" }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium">Automatic backups</div>
            <p className="text-xs text-muted-foreground mt-1">
              {enabled
                ? "This server is backed up daily and the last restore points are kept."
                : `Add daily backups for ${formatPrice(backupPriceMonthly)} / month, billed with your plan. A mid-period enable charges only the remaining part of the month.`}
            </p>
            {switchBlocked && (
              <p className="text-xs text-[var(--warning)] mt-1">
                Server is {server.status} — wait for it to settle before changing backups.
              </p>
            )}
          </div>
          {enabled ? (
            <Switch checked onCheckedChange={() => setConfirmDisable(true)} disabled={switching || switchBlocked} />
          ) : (
            <Button disabled={switching || switchBlocked} onClick={() => void enable()}>
              Enable backups
            </Button>
          )}
        </div>
      </div>

      {enabled && (
        <>
          <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
            <div className="text-sm font-medium">Backup window</div>
            <p className="text-xs text-muted-foreground">
              When the daily automatic backup runs (UTC). Last successful: {formatBackupDate(data?.lastSuccessful)}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Day</Label>
                <select
                  className="w-full border bg-background px-3 py-2"
                  value={day}
                  disabled={savingSchedule}
                  onChange={(e) => { setDay(e.target.value); setScheduleDirty(true); }}
                >
                  <option value="">Select day</option>
                  {BACKUP_DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Window (UTC)</Label>
                <select
                  className="w-full border bg-background px-3 py-2"
                  value={window_}
                  disabled={savingSchedule}
                  onChange={(e) => { setWindow_(e.target.value); setScheduleDirty(true); }}
                >
                  <option value="">Select window</option>
                  {BACKUP_WINDOWS.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </div>
            </div>
            <Button
              size="sm"
              disabled={!scheduleDirty || !day || !window_ || savingSchedule}
              onClick={() => void saveSchedule()}
            >
              {savingSchedule ? "Saving…" : "Save schedule"}
            </Button>
          </div>

          <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
            <div className="text-sm font-medium">Manual snapshot</div>
            <p className="text-xs text-muted-foreground">
              Captures the whole server now. One snapshot at a time — it replaces the previous one.
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                className="max-w-xs"
                placeholder="Snapshot label (optional)"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                disabled={snapshotting}
              />
              <Button
                variant="outline"
                disabled={snapshotting || snapshotInFlight}
                onClick={() => void takeSnapshot()}
              >
                {snapshotting ? "Snapshotting…" : "Take snapshot"}
              </Button>
            </div>
            {snapshotInFlight ? (
              <p className="text-xs text-muted-foreground">
                A snapshot is running — it replaces the previous one when it finishes.
              </p>
            ) : null}
          </div>

          <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
            <div className="text-sm font-medium mb-3">Restore points</div>
            {backupRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No backups yet — the first automatic backup appears after the next window.
              </p>
            ) : (
              <div className="divide-y">
                {backupRows.map((b: any) => (
                  <div key={`${b.kind}-${b.id}`} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <div>
                        {b.label || `${b.kind} backup`}
                        <span className="text-xs text-muted-foreground"> · {b.kind}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {b.status === "pending" ? "In progress" : formatBackupDate(b.finished || b.created)}
                        {b.status && b.status !== "pending" ? ` · ${b.status}` : ""}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={b.status === "pending" || restoring}
                      onClick={() => setRestoreTarget({ id: Number(b.id), label: String(b.label || `${b.kind} backup`) })}
                    >
                      Restore
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <details className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 text-sm">
        <summary className="cursor-pointer font-medium">How backups work</summary>
        <ul className="list-disc pl-5 text-xs text-muted-foreground mt-2 space-y-1">
          <li>Automatic backups run daily in the window you pick and rotate — older ones are replaced.</li>
          <li>One manual snapshot is kept in addition to the automatic set.</li>
          <li>Restoring overwrites the server's disks and config with the backup's contents, then reboots it.</li>
          <li>Disabling deletes the stored backups after a short retention window and is not refunded.</li>
        </ul>
      </details>

      {isLoading && <p className="text-sm text-muted-foreground">Loading backups…</p>}
      {isError && (
        <p className="text-sm text-destructive">{(error as any)?.message || "Failed to load backups"}</p>
      )}

      <AlertDialog open={confirmDisable} onOpenChange={setConfirmDisable}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disable backups?</AlertDialogTitle>
            <AlertDialogDescription>
              Stored backups are deleted after a short retention window and unused time is not refunded.
              The next renewal bills the plan only.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep backups</AlertDialogCancel>
            <AlertDialogAction onClick={() => void disable()}>
              Disable backups
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(restoreTarget)} onOpenChange={(open) => !open && !restoring && setRestoreTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore “{restoreTarget?.label}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This overwrites the server's disks and configuration with this backup and reboots it. Apps
              running now lose anything changed since the backup was taken. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void restore()}>
              {restoring ? "Restoring…" : "Restore and overwrite"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
