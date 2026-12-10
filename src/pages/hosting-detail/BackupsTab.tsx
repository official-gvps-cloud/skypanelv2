import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import {
  Archive,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Frame,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

type OperationStatus = "started" | "successful" | "failed";
type BackupDisplayStatus = "running" | "successful" | "partial" | "failed" | "unknown";
type BackupStorageKind = "enhance" | "s3";
type BackupDownloadKind = "website" | "email";
type DatabaseRestoreMode = "all" | "none" | "specific";
type EmailRestoreMode = "none" | "all" | "specific";

interface BackupComponent {
  status?: OperationStatus;
  size?: number;
  count?: number;
}

interface BackupComponents {
  files?: BackupComponent;
  databases?: BackupComponent;
  emails?: BackupComponent;
}

interface Backup {
  id: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  displayDate?: string | null;
  displayStatus?: BackupDisplayStatus;
  canRestore?: boolean;
  size?: number | null;
  filesSize?: number | null;
  mysqlDbsSize?: number | null;
  emailsSize?: number | null;
  mysqlDbsCount?: number | null;
  emailsCount?: number | null;
  homeDirStatus?: OperationStatus | null;
  mysqlDbsStatus?: OperationStatus | null;
  emailsStatus?: OperationStatus | null;
  snapshotDirName?: string | null;
  kind?: "manual" | "automatic" | "archive" | string | null;
  storageKind?: BackupStorageKind | string | null;
  description?: string | null;
  components?: BackupComponents;
}

interface BackupStatus {
  id?: string;
  action?: "backup" | "restore" | string;
  displayDate?: string | null;
  displayStatus?: BackupDisplayStatus;
  components?: BackupComponents;
  homeDirStatus?: OperationStatus | null;
  mysqlDbsStatus?: OperationStatus | null;
  emailsStatus?: OperationStatus | null;
}

interface DirectoryTreeNode {
  name: string;
  rel_path: string;
  node_type: "file" | "directory" | "symlink" | string;
  size: number;
  permissions: string;
  last_modified: string;
}

interface BackupsTabProps {
  subscriptionId: string;
}

const statusLabels: Record<BackupDisplayStatus, string> = {
  running: "Running",
  successful: "Successful",
  partial: "Partial",
  failed: "Failed",
  unknown: "Unknown",
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
}

function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes ?? 0);
  if (!Number.isFinite(value) || value <= 0) return "-";
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(2)} KB`;
  return `${value} B`;
}

function splitList(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function statusVariant(status: BackupDisplayStatus | undefined): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "successful":
      return "default";
    case "running":
    case "partial":
      return "secondary";
    case "failed":
      return "destructive";
    default:
      return "outline";
  }
}

function operationLabel(status: OperationStatus | null | undefined): string {
  switch (status) {
    case "started":
      return "Running";
    case "successful":
      return "Successful";
    case "failed":
      return "Failed";
    default:
      return "Not included";
  }
}

function storageQuery(backup: Backup | null): string {
  return backup?.storageKind === "enhance" || backup?.storageKind === "s3"
    ? `?storageKind=${encodeURIComponent(backup.storageKind)}`
    : "";
}

function backupSize(backup: Backup): number | null | undefined {
  const componentTotal =
    (backup.components?.files?.size ?? backup.filesSize ?? 0) +
    (backup.components?.databases?.size ?? backup.mysqlDbsSize ?? 0) +
    (backup.components?.emails?.size ?? backup.emailsSize ?? 0);

  return componentTotal > 0 ? componentTotal : backup.size;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function ComponentSummary({ backup }: { backup: Backup }) {
  const components = backup.components ?? {
    files: { status: backup.homeDirStatus ?? undefined, size: backup.filesSize ?? undefined },
    databases: {
      status: backup.mysqlDbsStatus ?? undefined,
      size: backup.mysqlDbsSize ?? undefined,
      count: backup.mysqlDbsCount ?? undefined,
    },
    emails: {
      status: backup.emailsStatus ?? undefined,
      size: backup.emailsSize ?? undefined,
      count: backup.emailsCount ?? undefined,
    },
  };

  return (
    <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
      <span>Files: {operationLabel(components.files?.status)}</span>
      <span>DB: {operationLabel(components.databases?.status)}</span>
      <span>Email: {operationLabel(components.emails?.status)}</span>
    </div>
  );
}

export default function BackupsTab({ subscriptionId }: BackupsTabProps) {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [backupSorting, setBackupSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [backupDescription, setBackupDescription] = useState("");
  const [createIncludeEmails, setCreateIncludeEmails] = useState(false);
  const [creating, setCreating] = useState(false);

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreBackup, setRestoreBackup] = useState<Backup | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreFiles, setRestoreFiles] = useState(true);
  const [restoreOnlyFiles, setRestoreOnlyFiles] = useState("");
  const [databaseMode, setDatabaseMode] = useState<DatabaseRestoreMode>("all");
  const [restoreDatabases, setRestoreDatabases] = useState("");
  const [emailMode, setEmailMode] = useState<EmailRestoreMode>("none");
  const [restoreEmails, setRestoreEmails] = useState("");

  const [backupsEnabled, setBackupsEnabled] = useState(true);
  const [togglingBackups, setTogglingBackups] = useState(false);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailBackup, setDetailBackup] = useState<Backup | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<BackupStatus | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [treeOpen, setTreeOpen] = useState(false);
  const [treeBackup, setTreeBackup] = useState<Backup | null>(null);
  const [treeOffset, setTreeOffset] = useState("");
  const [treeNodes, setTreeNodes] = useState<DirectoryTreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);

  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadKind, setDownloadKind] = useState<BackupDownloadKind>("website");
  const [downloading, setDownloading] = useState(false);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const hasRunningOperation = backupStatus?.displayStatus === "running";
  const disabledReason = backupsEnabled ? undefined : "Website backups are disabled";

  const loadData = useCallback(
    async (options?: { quiet?: boolean }) => {
      if (!subscriptionId) return;
      if (!options?.quiet) {
        setRefreshing(true);
      }
      setError(null);
      try {
        const [backupsRes, disabledRes, statusRes] = await Promise.allSettled([
          apiClient.get<{ backups?: Backup[] }>(`/hosting/backups/${subscriptionId}/backups`),
          apiClient.get<{ disabled?: boolean }>(`/hosting/backups/${subscriptionId}/backups-disabled`),
          apiClient.get<{ status?: BackupStatus | null }>(`/hosting/backups/${subscriptionId}/backup-status`),
        ]);

        if (backupsRes.status === "fulfilled") {
          const nextBackups = backupsRes.value.backups ?? [];
          setBackups(nextBackups);
          window.dispatchEvent(
            new CustomEvent("hosting:backups-changed", {
              detail: {
                subscriptionId,
                hasFirstBackup: nextBackups.some((backup) => backup.canRestore === true),
              },
            }),
          );
        } else {
          setError(backupsRes.reason instanceof Error ? backupsRes.reason.message : "Failed to load backups");
        }

        if (disabledRes.status === "fulfilled") {
          setBackupsEnabled(!disabledRes.value?.disabled);
        }

        setBackupStatus(statusRes.status === "fulfilled" ? statusRes.value.status ?? null : null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load backups");
      } finally {
        setLoading(false);
        if (!options?.quiet) {
          setRefreshing(false);
        }
      }
    },
    [subscriptionId],
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!hasRunningOperation) {
      return;
    }
    const interval = window.setInterval(() => {
      void loadData({ quiet: true });
    }, 5000);
    return () => window.clearInterval(interval);
  }, [hasRunningOperation, loadData]);

  const sortedBackups = useMemo(
    () =>
      [...backups].sort((a, b) => {
        const aTime = new Date(a.displayDate ?? a.startedAt ?? a.finishedAt ?? 0).getTime();
        const bTime = new Date(b.displayDate ?? b.startedAt ?? b.finishedAt ?? 0).getTime();
        return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
      }),
    [backups],
  );

  const handleCreate = async () => {
    if (!subscriptionId) return;
    setCreating(true);
    try {
      const work = apiClient.post(`/hosting/backups/${subscriptionId}/backups`, {
        description: backupDescription.trim() || undefined,
        includeEmails: createIncludeEmails,
      });
      toast.promise(work, {
        loading: "Creating backup…",
        success: "Backup created",
        error: (e: any) => e?.message || "Failed to create backup",
      });
      await work;
      setCreateOpen(false);
      setBackupDescription("");
      setCreateIncludeEmails(false);
      await loadData({ quiet: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (backup: Backup) => {
    if (!subscriptionId || !window.confirm("Delete this backup?")) return;
    setActionLoading(`delete-${backup.id}`);
    try {
      await apiClient.delete(`/hosting/backups/${subscriptionId}/backups/${backup.id}${storageQuery(backup)}`);
      toast.short("Backup deleted");
      await loadData({ quiet: true });
    } catch (err) {
      toast.errorDescribed("Failed to delete backup", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const buildRestorePayload = () => {
    const payload: Record<string, unknown> = {
      restoreFiles,
      includeEmails: emailMode !== "none",
    };

    const files = splitList(restoreOnlyFiles);
    if (restoreFiles && files.length > 0) {
      payload.restoreOnlyFiles = files;
    }

    if (databaseMode === "none") {
      payload.restoreDatabases = [];
    } else if (databaseMode === "specific") {
      payload.restoreDatabases = splitList(restoreDatabases);
    }

    if (emailMode === "all") {
      payload.restoreAllEmails = true;
    } else if (emailMode === "specific") {
      payload.restoreEmails = splitList(restoreEmails);
    }

    return payload;
  };

  const handleRestore = async () => {
    if (!subscriptionId || !restoreBackup) return;
    setRestoring(true);
    try {
      const work = apiClient.put(
        `/hosting/backups/${subscriptionId}/backups/${restoreBackup.id}${storageQuery(restoreBackup)}`,
        buildRestorePayload(),
      );
      toast.promise(work, {
        loading: "Restoring backup…",
        success: "Restore initiated",
        error: (e: any) => e?.message || "Failed to restore backup",
      });
      await work;
      setRestoreOpen(false);
      await loadData({ quiet: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setRestoring(false);
    }
  };

  const handleToggleBackups = async () => {
    if (!subscriptionId) return;
    setTogglingBackups(true);
    try {
      await apiClient.put(`/hosting/backups/${subscriptionId}/backups-disabled`, {
        disabled: backupsEnabled,
      });
      setBackupsEnabled(!backupsEnabled);
      toast.short(backupsEnabled ? "Website backups disabled" : "Website backups enabled");
    } catch (err) {
      toast.errorDescribed("Failed to update backups setting", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setTogglingBackups(false);
    }
  };

  const openRestore = (backup: Backup) => {
    setRestoreBackup(backup);
    setRestoreFiles(true);
    setRestoreOnlyFiles("");
    setDatabaseMode("all");
    setRestoreDatabases("");
    setEmailMode("none");
    setRestoreEmails("");
    setRestoreOpen(true);
  };

  const openDetails = async (backup: Backup) => {
    setDetailBackup(backup);
    setRestoreStatus(null);
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const [detailRes, restoreRes] = await Promise.allSettled([
        apiClient.get<{ backup?: Backup }>(`/hosting/backups/${subscriptionId}/backups/${backup.id}${storageQuery(backup)}`),
        apiClient.get<{ status?: BackupStatus | null }>(
          `/hosting/backups/${subscriptionId}/backups/${backup.id}/restore-status`,
        ),
      ]);
      if (detailRes.status === "fulfilled" && detailRes.value.backup) {
        setDetailBackup(detailRes.value.backup);
      }
      if (restoreRes.status === "fulfilled") {
        setRestoreStatus(restoreRes.value.status ?? null);
      }
    } catch (err) {
      toast.errorDescribed("Failed to load backup details", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDetailLoading(false);
    }
  };

  const loadDirectoryTree = async (backup: Backup, offset = treeOffset) => {
    setTreeLoading(true);
    try {
      const params = new URLSearchParams();
      if (offset.trim()) {
        params.set("offset", offset.trim());
      }
      const suffix = params.toString() ? `?${params.toString()}` : "";
      const data = await apiClient.get<{ nodes?: DirectoryTreeNode[] }>(
        `/hosting/backups/${subscriptionId}/backups/${backup.id}/directory-tree${suffix}`,
      );
      setTreeNodes(data.nodes ?? []);
    } catch (err) {
      toast.errorDescribed("Failed to load directory tree", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setTreeLoading(false);
    }
  };

  const openTree = async (backup: Backup) => {
    setTreeBackup(backup);
    setTreeOffset("");
    setTreeNodes([]);
    setTreeOpen(true);
    await loadDirectoryTree(backup, "");
  };

  const handleDownload = async () => {
    if (!subscriptionId) return;
    setDownloading(true);
    try {
      const { blob, filename } = await apiClient.getBlob(
        `/hosting/backups/${subscriptionId}/backup/download?backupDownloadKind=${downloadKind}`,
      );
      downloadBlob(blob, filename || `${downloadKind}-backup.tar.gz`);
      toast.short("Backup download started");
      setDownloadOpen(false);
    } catch (err) {
      toast.errorDescribed("Failed to download backup", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDownloading(false);
    }
  };

  const handleUpload = async () => {
    if (!subscriptionId || !uploadFile) return;
    setUploading(true);
    try {
      await apiClient.postBinary(
        `/hosting/backups/${subscriptionId}/backup/upload`,
        await uploadFile.arrayBuffer(),
        uploadFile.type || "application/gzip",
      );
      toast.short("Backup archive uploaded for restore");
      setUploadOpen(false);
      setUploadFile(null);
      await loadData({ quiet: true });
    } catch (err) {
      toast.errorDescribed("Failed to upload backup", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setUploading(false);
    }
  };

  const backupColumns: ColumnDef<Backup>[] = [
    {
      id: "date",
      accessorFn: (backup) => backup.displayDate ?? backup.startedAt ?? backup.finishedAt ?? "",
      header: ({ column }) => <DataGridColumnHeader title="Date" column={column} />,
      enableSorting: true,
      cell: ({ row }) => (
        <div className="whitespace-nowrap font-medium">
          <div>{formatDate(row.original.displayDate ?? row.original.startedAt ?? row.original.finishedAt)}</div>
          {row.original.finishedAt ? (
            <div className="text-xs text-muted-foreground">
              Finished {formatDate(row.original.finishedAt)}
            </div>
          ) : null}
        </div>
      ),
      meta: {
        autoSize: true,
        skeleton: <div className="h-4 w-32 rounded-sm bg-muted/60" />,
      },
    },
    {
      id: "status",
      accessorFn: (backup) => backup.displayStatus ?? "unknown",
      header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
      enableSorting: true,
      cell: ({ row }) => {
        const status = row.original.displayStatus ?? "unknown";
        return <Badge variant={statusVariant(status)}>{statusLabels[status]}</Badge>;
      },
      meta: {
        skeleton: <div className="h-5 w-16 rounded-sm bg-muted/60" />,
      },
    },
    {
      accessorKey: "kind",
      header: ({ column }) => <DataGridColumnHeader title="Kind" column={column} />,
      enableSorting: true,
      cell: ({ row }) => <span className="capitalize">{row.original.kind ?? "—"}</span>,
    },
    {
      accessorKey: "storageKind",
      header: ({ column }) => <DataGridColumnHeader title="Storage" column={column} />,
      enableSorting: true,
      cell: ({ row }) => <span className="uppercase">{row.original.storageKind ?? "—"}</span>,
    },
    {
      id: "size",
      accessorFn: (backup) => backupSize(backup) ?? 0,
      header: ({ column }) => <DataGridColumnHeader title="Size" column={column} />,
      enableSorting: true,
      cell: ({ row }) => <span className="tabular-nums">{formatBytes(backupSize(row.original))}</span>,
    },
    {
      id: "components",
      header: "Components",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="min-w-48">
          <ComponentSummary backup={row.original} />
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <span className="block text-right">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const backup = row.original;
        const status = backup.displayStatus ?? "unknown";
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Button variant="outline" size="sm" onClick={() => openDetails(backup)} title="View backup details">
              <Eye className="h-3 w-3" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openTree(backup)}
              disabled={backup.storageKind === "s3"}
              title={backup.storageKind === "s3" ? "S3 backups do not expose a directory tree" : "Browse directory tree"}
            >
              <FolderOpen className="h-3 w-3" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openRestore(backup)}
              disabled={!backup.canRestore || status === "running"}
              title={!backup.canRestore ? "Only successful or partial backups can be restored" : "Restore backup"}
            >
              <RotateCcw className="h-3 w-3" />
              <span className="ml-1">Restore</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleDelete(backup)}
              disabled={actionLoading === `delete-${backup.id}`}
              title="Delete backup"
            >
              {actionLoading === `delete-${backup.id}` ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
            </Button>
          </div>
        );
      },
      meta: {
        headerClassName: "text-right",
        cellClassName: "text-right",
      },
    },
  ];

  const backupTable = useReactTable({
    data: sortedBackups,
    columns: backupColumns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (backup) => backup.id,
    state: { sorting: backupSorting },
    onSortingChange: setBackupSorting,
  });

  if (loading && backups.length === 0) {
    return (
      <TerminalPanel title="Backups" prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading backups...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title="Backups" prompt="$">
        <div className="px-6 py-8 text-center">
          <p className="mb-3 text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={() => loadData()}>
            <RefreshCw className="mr-1.5 h-3 w-3" />
            Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  return (
    <TerminalPanel title="Backups" prompt="$">
      <div className="flex flex-col gap-3 border-b border-border/80 bg-muted/15 px-4 py-2">
        {/* Description */}
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Archive className="h-3.5 w-3.5 text-primary" />
          Manage website backups, restores, archives, and backup storage.
        </p>

        {/* Controls row with toggle on left, buttons on right */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Toggle switch */}
          <div className="flex items-center gap-2 rounded-md border border-border/60 bg-background/50 px-3 py-2">
            <Switch checked={backupsEnabled} onCheckedChange={handleToggleBackups} disabled={togglingBackups} />
            <span className="text-xs text-muted-foreground">Website backups</span>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => loadData()} disabled={refreshing}>
              <RefreshCw className={cn("mr-1.5 h-3 w-3", refreshing && "animate-spin")} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDownloadOpen(true)}>
              <Download className="mr-1.5 h-3 w-3" />
              Download
            </Button>
            <Button variant="outline" size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="mr-1.5 h-3 w-3" />
              Upload
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!backupsEnabled} title={disabledReason}>
              <Plus className="mr-1 h-4 w-4" />
              Backup Now
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {!backupsEnabled && (
          <div className="rounded-lg border border-border border-l-2 border-l-[var(--warning)] bg-card px-4 py-3 text-sm text-foreground">
            Website backups are disabled in Enhance. Automatic and manual backup creation are blocked until this is enabled.
          </div>
        )}

        {backupStatus && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium capitalize">
                  {backupStatus.action ?? "Backup"} {statusLabels[backupStatus.displayStatus ?? "unknown"]}
                </p>
                <p className="text-xs text-muted-foreground">Started {formatDate(backupStatus.displayDate)}</p>
              </div>
              <Badge variant={statusVariant(backupStatus.displayStatus)}>
                {statusLabels[backupStatus.displayStatus ?? "unknown"]}
              </Badge>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span>Files: {operationLabel(backupStatus.components?.files?.status ?? backupStatus.homeDirStatus)}</span>
              <span>Databases: {operationLabel(backupStatus.components?.databases?.status ?? backupStatus.mysqlDbsStatus)}</span>
              <span>Email: {operationLabel(backupStatus.components?.emails?.status ?? backupStatus.emailsStatus)}</span>
            </div>
          </div>
        )}

        <DataGrid
          table={backupTable}
          recordCount={sortedBackups.length}
          emptyMessage={
            <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-10 ring-1 ring-foreground/10">
              <EmptyHeader>
                <EmptyMedia>
                  <IconStack aria-hidden="true" className="h-20 w-18 text-primary">
                    <Archive className="size-4 text-primary" />
                  </IconStack>
                </EmptyMedia>
                <EmptyTitle>No backups found</EmptyTitle>
                <EmptyDescription>
                  Create a backup to add the first restore point.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
          tableLayout={{
            dense: true,
            rowBorder: true,
            headerBackground: true,
            headerSticky: true,
            width: "auto",
          }}
          tableClassNames={{
            header: "text-muted-foreground font-mono text-xs uppercase tracking-wide",
            body: "font-mono text-sm",
          }}
        >
          <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
            <FrameHeader className="flex-row items-center justify-between">
              <FrameTitle>Restore points</FrameTitle>
              <Badge variant="secondary" className="tabular-nums">
                {sortedBackups.length}
              </Badge>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              <DataGridScrollArea>
                <DataGridTable />
              </DataGridScrollArea>
            </FramePanel>
          </Frame>
        </DataGrid>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Backup</DialogTitle>
            <DialogDescription>Create a full website backup. Email backup is optional in Enhance.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="backup-note">Description (optional)</Label>
              <Input
                id="backup-note"
                placeholder="Before upgrading WordPress"
                value={backupDescription}
                onChange={(event) => setBackupDescription(event.target.value)}
              />
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="backup-include-emails"
                checked={createIncludeEmails}
                onCheckedChange={(checked) => setCreateIncludeEmails(Boolean(checked))}
              />
              <div className="space-y-1">
                <Label htmlFor="backup-include-emails">Include email data</Label>
                <p className="text-xs text-muted-foreground">Enhance skips email backups by default because they can be slow.</p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleCreate} disabled={creating || !backupsEnabled}>
              {creating && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
              Create Backup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={restoreOpen} onOpenChange={setRestoreOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Restore Backup</DialogTitle>
            <DialogDescription>
              Choose what Enhance should restore from this backup. This can overwrite current website data.
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[65vh]">
            <div className="space-y-5 py-2 pr-1">
            <div className="rounded-lg border p-3 text-sm">
              <div className="font-medium">{restoreBackup?.description || restoreBackup?.snapshotDirName || restoreBackup?.id}</div>
              <div className="text-xs text-muted-foreground">
                {formatDate(restoreBackup?.displayDate ?? restoreBackup?.startedAt)} · {restoreBackup?.storageKind ?? "storage unknown"}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-start gap-2">
                <Checkbox id="restore-files" checked={restoreFiles} onCheckedChange={(checked) => setRestoreFiles(Boolean(checked))} />
                <div className="space-y-1">
                  <Label htmlFor="restore-files">Restore website files</Label>
                  <p className="text-xs text-muted-foreground">Leave specific paths empty to restore the full home directory.</p>
                </div>
              </div>
              <Textarea
                aria-label="Specific files or directories"
                placeholder="Optional paths, one per line, such as public_html/wp-content"
                value={restoreOnlyFiles}
                onChange={(event) => setRestoreOnlyFiles(event.target.value)}
                disabled={!restoreFiles}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="database-mode">Databases</Label>
                <select
                  id="database-mode"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={databaseMode}
                  onChange={(event) => setDatabaseMode(event.target.value as DatabaseRestoreMode)}
                >
                  <option value="all">Restore all databases</option>
                  <option value="none">Do not restore databases</option>
                  <option value="specific">Restore specific databases</option>
                </select>
                {databaseMode === "specific" && (
                  <Textarea
                    aria-label="Specific databases"
                    placeholder="Database names, one per line"
                    value={restoreDatabases}
                    onChange={(event) => setRestoreDatabases(event.target.value)}
                  />
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="email-mode">Email</Label>
                <select
                  id="email-mode"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={emailMode}
                  onChange={(event) => setEmailMode(event.target.value as EmailRestoreMode)}
                >
                  <option value="none">Do not restore email</option>
                  <option value="all">Restore all mailboxes</option>
                  <option value="specific">Restore specific mailboxes</option>
                </select>
                {emailMode === "specific" && (
                  <Textarea
                    aria-label="Specific email mailboxes"
                    placeholder="Mailbox addresses, one per line"
                    value={restoreEmails}
                    onChange={(event) => setRestoreEmails(event.target.value)}
                  />
                )}
              </div>
            </div>
</div>
            </ScrollArea>
           <DialogFooter>
             <Button variant="outline" size="sm" onClick={() => setRestoreOpen(false)}>
               Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleRestore} disabled={restoring}>
              {restoring && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
              Restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Backup Details</DialogTitle>
            <DialogDescription>Enhance backup metadata and latest restore status.</DialogDescription>
          </DialogHeader>
          {detailLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="space-y-4 py-2 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Started</p>
                  <p>{formatDate(detailBackup?.startedAt ?? detailBackup?.displayDate)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Finished</p>
                  <p>{formatDate(detailBackup?.finishedAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Snapshot</p>
                  <p className="break-all">{detailBackup?.snapshotDirName ?? "-"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Description</p>
                  <p>{detailBackup?.description ?? "-"}</p>
                </div>
              </div>
              {detailBackup && <ComponentSummary backup={detailBackup} />}
              <div className="rounded-lg border p-3">
                <p className="mb-2 text-xs font-medium uppercase text-muted-foreground">Last restore</p>
                {restoreStatus ? (
                  <div className="space-y-1">
                    <Badge variant={statusVariant(restoreStatus.displayStatus)}>
                      {statusLabels[restoreStatus.displayStatus ?? "unknown"]}
                    </Badge>
                    <p className="text-xs text-muted-foreground">Started {formatDate(restoreStatus.displayDate)}</p>
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <span>Files: {operationLabel(restoreStatus.components?.files?.status)}</span>
                      <span>Databases: {operationLabel(restoreStatus.components?.databases?.status)}</span>
                      <span>Email: {operationLabel(restoreStatus.components?.emails?.status)}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No restore status available.</p>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={treeOpen} onOpenChange={setTreeOpen}>
        <DialogContent className="flex max-h-[min(90vh,56rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-3 overflow-hidden sm:max-w-4xl">
          <DialogHeader className="shrink-0">
            <DialogTitle>Backup Directory Tree</DialogTitle>
            <DialogDescription>Browse files captured in the Enhance backup snapshot.</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex shrink-0 gap-2">
              <Input
                className="min-w-0 flex-1"
                placeholder="Optional offset, such as public_html"
                value={treeOffset}
                onChange={(event) => setTreeOffset(event.target.value)}
              />
              <Button variant="outline" className="shrink-0" onClick={() => treeBackup && loadDirectoryTree(treeBackup)} disabled={treeLoading}>
                {treeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Browse"}
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[12rem]">Name</TableHead>
                    <TableHead className="whitespace-nowrap">Type</TableHead>
                    <TableHead className="whitespace-nowrap">Size</TableHead>
                    <TableHead className="whitespace-nowrap">Permissions</TableHead>
                    <TableHead className="whitespace-nowrap">Modified</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {treeNodes.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                        {treeLoading ? "Loading..." : "No files found."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    treeNodes.map((node) => (
                      <TableRow key={node.rel_path || node.name}>
                        <TableCell className="max-w-[min(28rem,40vw)]">
                          <div className="truncate font-medium" title={node.name}>{node.name}</div>
                          <div className="truncate text-xs text-muted-foreground" title={node.rel_path}>{node.rel_path}</div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{node.node_type}</TableCell>
                        <TableCell className="whitespace-nowrap">{formatBytes(node.size)}</TableCell>
                        <TableCell className="whitespace-nowrap">{node.permissions}</TableCell>
                        <TableCell className="whitespace-nowrap">{formatDate(node.last_modified)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={downloadOpen} onOpenChange={setDownloadOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Download Backup Archive</DialogTitle>
            <DialogDescription>Download the current website or email backup archive from Enhance.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="download-kind">Archive type</Label>
            <select
              id="download-kind"
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={downloadKind}
              onChange={(event) => setDownloadKind(event.target.value as BackupDownloadKind)}
            >
              <option value="website">Website</option>
              <option value="email">Email</option>
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDownloadOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleDownload} disabled={downloading}>
              {downloading && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
              Download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Upload Backup Archive</DialogTitle>
            <DialogDescription>Upload and restore a `.tar.gz` archive through Enhance.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="backup-upload">Archive file</Label>
            <Input
              id="backup-upload"
              type="file"
              accept=".tar.gz,.tgz,application/gzip,application/x-gzip"
              onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleUpload} disabled={uploading || !uploadFile}>
              {uploading && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TerminalPanel>
  );
}
