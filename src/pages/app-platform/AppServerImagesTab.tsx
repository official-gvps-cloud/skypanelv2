import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Layers, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platformKeys } from "@/hooks/usePlatform";
import { friendlyPlatformAgentError, pollPlatformJobResult } from "@/lib/platformJobPoll";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatCard } from "@/components/shared/stat-card";
import { IconStack } from "@/components/shared/icon-stack";
import { Frame, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/shared/frame";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";

type HostImage = {
  id: string;
  repository: string;
  tag: string;
  size: string;
  created: string;
};

function parseImages(data: unknown): HostImage[] {
  const raw = data && typeof data === "object" && Array.isArray((data as { images?: unknown }).images)
    ? (data as { images: unknown[] }).images
    : [];
  return raw.map((row) => {
    const r = (row || {}) as Record<string, unknown>;
    return {
      id: String(r.id || ""),
      repository: String(r.repository || ""),
      tag: String(r.tag || ""),
      size: String(r.size || ""),
      created: String(r.created || ""),
    };
  }).filter((img) => img.id || img.repository);
}

function imageKey(img: HostImage) {
  return `${img.id}:${img.repository}:${img.tag}`;
}

export default function AppServerImagesTab({
  server,
}: {
  server: { id: string; agent_connected?: boolean | null; status?: string };
}) {
  const qc = useQueryClient();
  const offline = server.agent_connected === false;
  const [sorting, setSorting] = useState<SortingState>([{ id: "repository", desc: false }]);
  const [pullRef, setPullRef] = useState("");
  const [pulling, setPulling] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [pruneOpen, setPruneOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<HostImage | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: platformKeys.images(server.id),
    enabled: !offline,
    retry: false,
    queryFn: async () => {
      const queued = (await apiClient.get(`/platform/servers/${server.id}/images`)) as { jobId: string };
      const result = await pollPlatformJobResult(queued.jobId, { timeoutMs: 60_000 });
      return { images: parseImages(result.data) };
    },
  });

  const images = data?.images ?? [];
  const dangling = images.filter((img) => img.repository === "<none>" || img.tag === "<none>").length;
  const repos = new Set(images.filter((img) => img.repository && img.repository !== "<none>").map((img) => img.repository)).size;
  const errorMessage = error instanceof Error ? friendlyPlatformAgentError(error.message) : null;

  const columns = useMemo<ColumnDef<HostImage>[]>(
    () => [
      {
        accessorKey: "repository",
        header: ({ column }) => <DataGridColumnHeader title="Repository" column={column} />,
        cell: ({ row }) => (
          <span className="font-mono text-xs break-all">{row.original.repository || "—"}</span>
        ),
      },
      {
        accessorKey: "tag",
        header: ({ column }) => <DataGridColumnHeader title="Tag" column={column} />,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.tag || "—"}</span>,
      },
      {
        accessorKey: "size",
        header: ({ column }) => <DataGridColumnHeader title="Size" column={column} />,
        cell: ({ row }) => <span className="tabular-nums text-xs">{row.original.size || "—"}</span>,
      },
      {
        accessorKey: "created",
        header: ({ column }) => <DataGridColumnHeader title="Created" column={column} />,
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.created || "—"}</span>,
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setDeleteTarget(row.original);
            }}
          >
            <Trash2 className="h-3 w-3 mr-1.5" />
            Delete
          </Button>
        ),
      },
    ],
    [],
  );

  const table = useReactTable({
    data: images,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: imageKey,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const pull = async () => {
    const image = pullRef.trim();
    if (!image || pulling) return;
    setPulling(true);
    try {
      const queued = (await apiClient.post(`/platform/servers/${server.id}/images/pull`, { image })) as { jobId: string };
      await pollPlatformJobResult(queued.jobId, { timeoutMs: 10 * 60_000, intervalMs: 2000 });
      toast.success(`Pulled ${image}`);
      setPullRef("");
      await qc.invalidateQueries({ queryKey: platformKeys.images(server.id) });
    } catch (err: any) {
      toast.error(friendlyPlatformAgentError(err?.message || "Pull failed"));
    } finally {
      setPulling(false);
    }
  };

  const prune = async () => {
    if (pruning) return;
    setPruning(true);
    try {
      const queued = (await apiClient.post(`/platform/servers/${server.id}/prune`, {})) as { jobId?: string };
      if (queued.jobId) {
        await pollPlatformJobResult(queued.jobId, { timeoutMs: 5 * 60_000, intervalMs: 2000 });
      }
      toast.success("Removed unused images, containers, and networks");
      setPruneOpen(false);
      await qc.invalidateQueries({ queryKey: platformKeys.images(server.id) });
    } catch (err: any) {
      toast.error(friendlyPlatformAgentError(err?.message || "Prune failed"));
    } finally {
      setPruning(false);
    }
  };

  const removeImage = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const target = deleteTarget.id || `${deleteTarget.repository}:${deleteTarget.tag}`;
      const queued = (await apiClient.delete(`/platform/servers/${server.id}/images`, { id: target })) as { jobId: string };
      await pollPlatformJobResult(queued.jobId, { timeoutMs: 120_000 });
      toast.success("Image deleted");
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: platformKeys.images(server.id) });
    } catch (err: any) {
      toast.error(friendlyPlatformAgentError(err?.message || "Delete failed"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-medium">Images</h3>
          <p className="text-sm text-muted-foreground">
            Docker images on this server. Deleting an app now removes the images it pulled. Images still in use by a running container cannot be deleted.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={offline || isFetching}>
          {isFetching ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <RefreshCw className="h-3 w-3 mr-1.5" />}
          Refresh
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard title="Images" value={offline ? "—" : String(images.length)} context="On this server" />
        <StatCard title="Repositories" value={offline ? "—" : String(repos)} context="Named images" />
        <StatCard title="Dangling" value={offline ? "—" : String(dangling)} context="Untagged leftover layers" />
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          className="font-mono text-sm"
          placeholder="hello-world:latest"
          value={pullRef}
          onChange={(e) => setPullRef(e.target.value)}
          disabled={offline || pulling}
          onKeyDown={(e) => {
            if (e.key === "Enter") void pull();
          }}
        />
        <Button disabled={offline || pulling || !pullRef.trim()} onClick={() => void pull()}>
          {pulling && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {pulling ? "Pulling…" : "Pull image"}
        </Button>
        <Button variant="outline" disabled={offline || pruning} onClick={() => setPruneOpen(true)}>
          Remove unused
        </Button>
      </div>

      {offline ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="mx-auto h-24 w-22 text-primary">
                <Layers className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>Agent is offline</EmptyTitle>
            <EmptyDescription>
              Image list, pull, and delete need a live agent.{" "}
              <Link to={`/app-platform/${server.id}/settings`} className="text-primary underline-offset-4 hover:underline">
                Reinstall the agent in Settings
              </Link>
              {" "}if this is an old server.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : errorMessage ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="mx-auto h-24 w-22 text-primary">
                <Layers className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>Could not list images</EmptyTitle>
            <EmptyDescription>
              {errorMessage}{" "}
              <Link to={`/app-platform/${server.id}/settings`} className="text-primary underline-offset-4 hover:underline">
                Reinstall the agent in Settings
              </Link>
              {" "}if this host is on an older agent.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Listing images…
        </div>
      ) : (
        <DataGrid
          table={table}
          recordCount={images.length}
          emptyMessage={
            <Empty className="bg-transparent py-10">
              <EmptyHeader>
                <EmptyTitle>No images on this server</EmptyTitle>
                <EmptyDescription>Pull a public image, or install an app from the store.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
          tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
          tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
        >
          <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
            <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
              <FrameTitle>Host images</FrameTitle>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              <DataGridScrollArea>
                <DataGridTable />
              </DataGridScrollArea>
            </FramePanel>
            <FrameFooter>
              <DataGridPagination sizes={[10, 20, 50]} />
            </FrameFooter>
          </Frame>
        </DataGrid>
      )}

      <ConfirmationDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Delete image"
        description={
          deleteTarget
            ? `Remove ${deleteTarget.repository}:${deleteTarget.tag} (${deleteTarget.id || "no id"}) from this server? Docker will refuse if a running container still uses it.`
            : ""
        }
        confirmText={deleting ? "Deleting…" : "Delete image"}
        variant="destructive"
        isLoading={deleting}
        onConfirm={() => void removeImage()}
      />
      <ConfirmationDialog
        isOpen={pruneOpen}
        onClose={() => {
          if (!pruning) setPruneOpen(false);
        }}
        title="Remove unused images, containers, and networks"
        description="This runs docker system prune -af on this server. Images still used by a running app are kept."
        confirmText={pruning ? "Removing…" : "Remove unused"}
        variant="warning"
        isLoading={pruning}
        onConfirm={() => void prune()}
      />
    </div>
  );
}
