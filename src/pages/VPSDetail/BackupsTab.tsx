import { CalendarClock, Cloud, Info, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import { BRAND_NAME } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import type { BackupPricing, VpsInstanceDetail } from "./types";

interface ChoiceOption {
  value: string;
  label: string;
}

interface BackupsTabProps {
  detail: VpsInstanceDetail | null;
  backupPricing: BackupPricing | null;
  backupsEnabled: boolean;
  backupToggleBusy: boolean;
  snapshotBusy: boolean;
  snapshotLabel: string;
  scheduleDay: string;
  scheduleWindow: string;
  scheduleBusy: boolean;
  scheduleDirty: boolean;
  normalizedOriginalDay: string;
  normalizedOriginalWindow: string;
  restoreBusyId: number | null;
  snapshotId: number | null;
  snapshotRestoreBusy: boolean;
  backupDayChoices: ChoiceOption[];
  backupWindowChoices: ChoiceOption[];
  onSnapshotLabelChange: (value: string) => void;
  onScheduleDayChange: (value: string) => void;
  onScheduleWindowChange: (value: string) => void;
  onBackupAction: (action: "enable" | "disable" | "snapshot") => void;
  onBackupScheduleSave: () => void;
  onBackupScheduleReset: () => void;
  onBackupRestore: (backupId: number) => void;
  describeBackupWindow: (value: string) => string;
  formatCurrency: (value: number) => string;
  formatHourlyCurrency: (value: number) => string;
  formatDateTime: (value: string | null) => string;
  formatRelativeTime: (value: string | null) => string;
  formatSizeFromMb: (sizeMb: number) => string;
}

export default function BackupsTab({
  detail,
  backupPricing,
  backupsEnabled,
  backupToggleBusy,
  snapshotBusy,
  snapshotLabel,
  scheduleDay,
  scheduleWindow,
  scheduleBusy,
  scheduleDirty,
  normalizedOriginalDay,
  normalizedOriginalWindow,
  restoreBusyId,
  snapshotId,
  snapshotRestoreBusy,
  backupDayChoices,
  backupWindowChoices,
  onSnapshotLabelChange,
  onScheduleDayChange,
  onScheduleWindowChange,
  onBackupAction,
  onBackupScheduleSave,
  onBackupScheduleReset,
  onBackupRestore,
  describeBackupWindow,
  formatCurrency,
  formatHourlyCurrency,
  formatDateTime,
  formatRelativeTime,
  formatSizeFromMb,
}: BackupsTabProps) {
  return (
    <section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
      <div className="px-3 sm:px-6 py-3 sm:py-4 space-y-1">
        <h2 className="flex items-center gap-2 text-base sm:text-lg font-semibold text-foreground">
          <ShieldCheck className="h-5 w-5 text-primary" />
          Backup Protection
        </h2>
        <p className="text-sm text-muted-foreground">
          Automatic snapshots captured by the underlying platform.
          {detail?.providerName && (
            <span className="block mt-1 text-xs text-warning">
              Note: Backup features may vary by provider. Some options may not be available for {detail.providerName}.
            </span>
          )}
          <span className="block mt-1 text-xs text-muted-foreground">
            {BRAND_NAME} allows one manual snapshot at a time. Capturing a new
            snapshot will replace the previous one.
          </span>
        </p>
      </div>
      <div className="px-4 py-4 space-y-5">
        <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-foreground">
            <span className="flex items-center gap-2">
              <Info className="h-4 w-4 text-muted-foreground" />
              How backups work
            </span>
            <span className="text-xs text-muted-foreground group-open:hidden">
              Show details
            </span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">
              Hide details
            </span>
          </summary>
          <ul className="mt-3 space-y-2 text-xs text-muted-foreground">
            <li className="flex gap-2">
              <span aria-hidden className="text-foreground">•</span>
              <span>
                <span className="font-medium text-foreground">One manual snapshot at a time.</span>{" "}
                {BRAND_NAME} keeps a single user-captured snapshot. Capturing
                a new snapshot replaces the previous one — there is no
                &ldquo;list of manual snapshots.&rdquo;
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-foreground">•</span>
              <span>
                <span className="font-medium text-foreground">Automatic backups rotate weekly.</span>{" "}
                {BRAND_NAME} takes one snapshot on the day and 2-hour
                window you set in the schedule below. The most recent
                restore points are shown here (up to 5).
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-foreground">•</span>
              <span>
                <span className="font-medium text-foreground">Restoring a backup overwrites the current disks.</span>{" "}
                The restore confirmation dialog is the only safeguard —
                read it before you confirm.
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-foreground">•</span>
              <span>
                <span className="font-medium text-foreground">Disabling backups starts a 24-hour cooldown.</span>{" "}
                {BRAND_NAME} will reject a re-enable request for 24
                hours after the moment backups are turned off.
              </span>
            </li>
          </ul>
        </details>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm">
            <ShieldCheck className={`h-4 w-4 ${detail?.backups?.enabled ? "text-success" : "text-muted-foreground"}`} />
            <span className="font-medium ">{detail?.backups?.enabled ? "Backups Enabled" : "Backups Disabled"}</span>
          </div>
          <div className="text-xs uppercase tracking-wide text-muted-foreground">
            {detail?.backups?.schedule
              ? `Schedule: ${detail.backups.schedule.day ?? "Any day"} · Window ${detail.backups.schedule.window ?? "Automatic"}`
              : "No schedule data available"}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onBackupAction(backupsEnabled ? "disable" : "enable")}
                disabled={backupToggleBusy}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary ${backupsEnabled ? "border border-destructive/40 text-destructive hover:bg-destructive/10" : "bg-primary text-primary-foreground hover:bg-primary/90"}`}
              >
                {backupToggleBusy ? "Applying..." : backupsEnabled ? "Disable backups" : "Enable backups"}
              </button>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <label className="text-xs uppercase tracking-wide text-muted-foreground">Snapshot label</label>
              <input
                type="text"
                value={snapshotLabel}
                onChange={(event) => onSnapshotLabelChange(event.target.value)}
                placeholder="Label for this snapshot (replaces any previous one)"
                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary   dark:placeholder:text-muted-foreground"
                disabled={snapshotBusy}
              />
              <Button
                type="button"
                onClick={() => onBackupAction("snapshot")}
                disabled={snapshotBusy || !backupsEnabled}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary ${snapshotBusy || !backupsEnabled ? "bg-primary/40 text-primary-foreground/60 cursor-not-allowed" : "bg-primary text-primary-foreground hover:bg-primary/90 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"}`}
              >
                {snapshotBusy ? "Capturing..." : "Capture new snapshot"}
              </Button>
            </div>
          </div>
          {!backupsEnabled && (
            <p className="mt-3 text-xs text-muted-foreground">
              Manual snapshots require backups to be enabled. Toggle backups on to request a new snapshot.
            </p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            {BRAND_NAME} requires a 24-hour cooldown between disabling and
            re-enabling backups. Plan around this before turning backups off.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <CalendarClock className="h-4 w-4 text-primary" />
                Automated backup schedule
              </h3>
              <p className="text-xs text-muted-foreground">
                Choose the preferred weekly snapshot day and two-hour window. Leave either field on auto to let the provider pick.
              </p>
              <p className="text-xs text-muted-foreground">
                Current provider selection: {normalizedOriginalDay ? normalizedOriginalDay : "Auto"} · {normalizedOriginalWindow ? describeBackupWindow(normalizedOriginalWindow) : "Auto"}
              </p>
            </div>
            <div className="grid w-full gap-3 sm:grid-cols-2 lg:w-auto">
              <div className="flex flex-col gap-1">
                <label className="text-xs uppercase tracking-wide text-muted-foreground">Preferred day</label>
                <Select
                  value={scheduleDay}
                  onValueChange={onScheduleDayChange}
                  disabled={!backupsEnabled || scheduleBusy}
                >
                  <SelectTrigger className="w-full" id="backup-schedule-day">
                    <SelectValue placeholder="Auto (provider selected)" />
                  </SelectTrigger>
                  <SelectContent>
                    {backupDayChoices.map((option) => (
                      <SelectItem key={option.value || "auto"} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs uppercase tracking-wide text-muted-foreground">Backup window</label>
                <Select
                  value={scheduleWindow}
                  onValueChange={onScheduleWindowChange}
                  disabled={!backupsEnabled || scheduleBusy}
                >
                  <SelectTrigger className="w-full" id="backup-schedule-window">
                    <SelectValue placeholder="Auto (provider selected)" />
                  </SelectTrigger>
                  <SelectContent>
                    {backupWindowChoices.map((option) => (
                      <SelectItem key={option.value || "auto"} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={onBackupScheduleSave}
              disabled={!backupsEnabled || scheduleBusy || !scheduleDirty}
              variant="default"
              size="sm"
            >
              {scheduleBusy ? "Saving..." : "Save schedule"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onBackupScheduleReset}
              disabled={!scheduleDirty || scheduleBusy}
            >
              Reset
            </Button>
          </div>
          {!backupsEnabled && (
            <p className="mt-3 text-xs text-muted-foreground">Enable backups to configure the automated schedule.</p>
          )}
        </div>

        {backupPricing && (
          <div className="rounded-lg border border-border bg-card px-4 py-4 text-sm text-foreground">
            <p className="font-semibold text-foreground">Plan add-on pricing</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Enabling backups adds {formatCurrency(backupPricing.monthly)} / month ({formatHourlyCurrency(backupPricing.hourly)} hourly) - 40% of your selected plan.
            </p>
          </div>
        )}

        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Last successful backup</p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {detail?.backups?.lastSuccessful
              ? `${formatDateTime(detail.backups.lastSuccessful)} (${formatRelativeTime(detail.backups.lastSuccessful)})`
              : "No successful backups recorded yet"}
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Cloud className="h-4 w-4 text-primary" />
              Automatic backups
            </h3>
            <p className="text-xs text-muted-foreground">Most recent restore points (up to 5 shown).</p>
          </div>
          {detail?.backups?.automatic && detail.backups.automatic.length > 0 ? (
            <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {detail.backups.automatic.slice(0, 5).map((backup) => {
                const backupId = typeof backup.id === "number" ? backup.id : null;
                const restoreAvailable = Boolean(backup.available && backupId !== null);
                const automaticRestoreBusy = backupId !== null && restoreBusyId === backupId;
                const restoreDisabled = !restoreAvailable || restoreBusyId !== null;
                const itemKey = backupId ?? backup.created ?? backup.label ?? Math.random().toString(36);

                return (
                  <div
                    key={itemKey}
                    className="flex flex-col gap-2 px-4 py-3 text-sm bg-background/60 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-medium text-foreground">{backup.label || `Backup ${backupId ?? ""}`}</p>
                      <p className="text-xs text-muted-foreground">
                        {backup.created ? `${formatDateTime(backup.created)} (${formatRelativeTime(backup.created)})` : "Pending"}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                      <div className="flex items-center gap-4">
                        <span className={`text-xs font-semibold uppercase tracking-wide ${backup.available ? "text-success" : "text-warning"}`}>
                          {backup.status || "pending"}
                        </span>
                        <span className="text-xs text-muted-foreground">{formatSizeFromMb(backup.totalSizeMb)}</span>
                      </div>
                      {restoreAvailable && (
                        <button
                          type="button"
                          onClick={() => {
                            if (backupId !== null) {
                              onBackupRestore(backupId);
                            }
                          }}
                          disabled={restoreDisabled}
                          className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary ${restoreDisabled ? "bg-primary/40 text-primary-foreground/60 cursor-not-allowed" : "bg-primary text-primary-foreground hover:bg-primary/90 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"}`}
                        >
                          <RotateCcw className={`h-4 w-4 ${automaticRestoreBusy ? "animate-spin" : ""}`} />
                          {automaticRestoreBusy ? "Restoring..." : "Restore"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center">
              <p className="text-sm font-medium text-foreground">No automatic backups captured yet.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Enable backups and wait for the next provider snapshot window to populate this list.
              </p>
            </div>
          )}

          {backupsEnabled ? (
            <div className="rounded-lg border border-primary/20 bg-primary/10 px-4 py-4 text-sm text-foreground">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <span>Current manual snapshot</span>
                </div>
                {snapshotId !== null && (
                  <button
                    type="button"
                    onClick={() => onBackupRestore(snapshotId)}
                    disabled={restoreBusyId !== null}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary ${restoreBusyId !== null ? "bg-primary/40 text-primary-foreground/60 cursor-not-allowed" : "bg-primary text-primary-foreground hover:bg-primary/90 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"}`}
                  >
                    <RotateCcw className={`h-4 w-4 ${snapshotRestoreBusy ? "animate-spin" : ""}`} />
                    {snapshotRestoreBusy ? "Restoring..." : "Restore snapshot"}
                  </button>
                )}
              </div>
              {detail?.backups?.snapshot ? (
                <>
                  <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      Captured {detail.backups.snapshot.created ? formatDateTime(detail.backups.snapshot.created) : "at an unknown time"}
                      {detail.backups.snapshot.label ? ` · ${detail.backups.snapshot.label}` : ""}.
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Capturing a new snapshot above will replace this one. The provider does
                    not support deleting a snapshot without disabling backups.
                  </p>
                </>
              ) : detail?.backups?.snapshotInProgress ? (
                <p className="mt-2 text-xs text-muted-foreground">A snapshot is currently running.</p>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  No manual snapshot captured yet. Use the snapshot label above to
                  capture the first restore point — the next snapshot will replace
                  the previous one.
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
