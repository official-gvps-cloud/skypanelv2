import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ExternalLink, Globe } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/reui/badge";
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
import { PlatformCustomDomainSetup } from "@/components/AppServers/PlatformCustomDomainSetup";
import { platformKeys, usePlatformApps, usePlatformDomains, usePlatformServer } from "@/hooks/usePlatform";

type DomainRow = {
  id: string;
  hostname: string;
  kind: string;
  dns_status: string;
  ssl_status: string;
  is_primary: boolean;
  dns_check_count?: number;
  dns_last_checked_at?: string | null;
};

type DomainUiStatus = "ready" | "waiting_dns" | "https_pending" | "needs_attention";

const DNS_CHECK_COOLDOWN_MS = 5 * 60 * 1000;

function domainUiStatus(d: DomainRow): DomainUiStatus {
  if (d.kind !== "custom") return "ready";
  if (d.dns_status === "error" || d.ssl_status === "error") return "needs_attention";
  if (d.dns_status !== "verified") return "waiting_dns";
  if (d.ssl_status !== "active") return "https_pending";
  return "ready";
}

function verifyCooldownMs(d: DomainRow): number {
  if (!d.dns_last_checked_at) return 0;
  const elapsed = Date.now() - new Date(d.dns_last_checked_at).getTime();
  if (!Number.isFinite(elapsed)) return 0;
  return Math.max(0, DNS_CHECK_COOLDOWN_MS - elapsed);
}

function verifyCooldownLabel(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `Next check in ${minutes}m`;
}

function StatusBadge({ status }: { status: DomainUiStatus }) {
  if (status === "ready") {
    return <Badge variant="success-light" size="sm">Ready</Badge>;
  }
  if (status === "waiting_dns") {
    return <Badge variant="warning-light" size="sm">Waiting on DNS</Badge>;
  }
  if (status === "https_pending") {
    return <Badge variant="info-light" size="sm">HTTPS pending</Badge>;
  }
  return <Badge variant="destructive-light" size="sm">Needs attention</Badge>;
}

export default function AppServerDomainsTab({ serverId }: { serverId: string }) {
  const { data } = usePlatformApps(serverId);
  const apps = data?.apps ?? [];
  const [appId, setAppId] = useState("");
  const selected = appId || apps[0]?.id;
  const qc = useQueryClient();
  const { data: domainsData } = usePlatformDomains(selected);
  const [hostname, setHostname] = useState("");
  const [adding, setAdding] = useState(false);
  const [busyDomainId, setBusyDomainId] = useState<string | null>(null);
  const [setupFocus, setSetupFocus] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([{ id: "hostname", desc: false }]);
  const server = usePlatformServer(serverId).data?.server;
  const domains = useMemo(
    () => (domainsData?.domains ?? []) as DomainRow[],
    [domainsData?.domains],
  );
  const customCount = domains.filter((d) => d.kind === "custom").length;
  const waitingCount = domains.filter((d) => domainUiStatus(d) === "waiting_dns").length;
  const setupHostnames = domains
    .filter((d) => {
      if (d.kind !== "custom") return false;
      const status = domainUiStatus(d);
      return status === "waiting_dns" || status === "needs_attention";
    })
    .map((d) => d.hostname);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: platformKeys.domains(selected) });
  };

  const add = async () => {
    if (!selected || adding || !hostname.trim()) return;
    setAdding(true);
    try {
      const added = (await apiClient.post(`/platform/apps/${selected}/domains`, { hostname })) as { domain?: DomainRow };
      if (added?.domain?.dns_status === "verified") {
        toast.success("DNS looks good — HTTPS is being set up.");
      } else {
        toast.success("Added. Point DNS, then wait or tap Verify.");
      }
      setHostname("");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to add domain");
    } finally {
      setAdding(false);
    }
  };

  const verify = async (domainId: string) => {
    const row = domains.find((d) => d.id === domainId);
    if (busyDomainId || (row && verifyCooldownMs(row) > 0)) return;
    setBusyDomainId(domainId);
    try {
      const result = (await apiClient.post(`/platform/domains/${domainId}/verify`, {})) as { verified?: boolean };
      if (result?.verified) {
        toast.success("DNS looks good — HTTPS is being set up.");
      } else {
        toast.success("Still waiting on DNS. Check the CNAME, then try again.");
      }
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Verification failed");
    } finally {
      setBusyDomainId(null);
    }
  };

  const remove = async (domainId: string) => {
    if (busyDomainId) return;
    setBusyDomainId(domainId);
    try {
      await apiClient.delete(`/platform/domains/${domainId}`);
      toast.success("Domain removed");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to remove domain");
    } finally {
      setBusyDomainId(null);
    }
  };

  const makePrimary = async (domainId: string) => {
    if (busyDomainId) return;
    setBusyDomainId(domainId);
    try {
      await apiClient.post(`/platform/domains/${domainId}/primary`, {});
      toast.success("Primary domain updated");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to set primary domain");
    } finally {
      setBusyDomainId(null);
    }
  };

  const columns = useMemo<ColumnDef<DomainRow>[]>(
    () => [
      {
        accessorKey: "hostname",
        header: ({ column }) => <DataGridColumnHeader title="Domain" column={column} />,
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-mono text-xs break-all">{row.original.hostname}</span>
            {row.original.is_primary && (
              <Badge variant="primary-light" size="sm">Primary</Badge>
            )}
          </div>
        ),
      },
      {
        id: "status",
        accessorFn: (row) => domainUiStatus(row),
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
        cell: ({ row }) => <StatusBadge status={domainUiStatus(row.original)} />,
      },
      {
        id: "open",
        enableSorting: false,
        header: () => <span className="sr-only">Open</span>,
        cell: ({ row }) => (
          <a
            href={`https://${row.original.hostname}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            Open
            <ExternalLink className="h-3 w-3" />
          </a>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const d = row.original;
          const busy = busyDomainId === d.id;
          const status = domainUiStatus(d);
          const cooldown = verifyCooldownMs(d);
          const canPrimary = !d.is_primary && (d.kind !== "custom" || d.dns_status === "verified");
          const showSetup = d.kind === "custom" && (status === "waiting_dns" || status === "needs_attention");
          const showVerify = d.kind === "custom" && status !== "ready";
          return (
            <div className="flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
              {showSetup && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSetupFocus(d.hostname);
                    document.getElementById("platform-custom-domain-setup")?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  }}
                >
                  Setup DNS
                </Button>
              )}
              {showVerify && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || cooldown > 0}
                  onClick={() => void verify(d.id)}
                >
                  {busy ? "Checking…" : cooldown > 0 ? verifyCooldownLabel(cooldown) : "Verify"}
                </Button>
              )}
              {d.kind === "custom" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void remove(d.id)}
                >
                  Remove
                </Button>
              )}
              {canPrimary && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void makePrimary(d.id)}
                >
                  Make primary
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [busyDomainId, selected, domains],
  );

  const table = useReactTable({
    data: domains,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Every app gets a free address. Add your own domain if you want shop.com instead.
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard title="Apps on this server" value={String(apps.length)} context="Installed apps" />
        <StatCard title="Custom domains" value={selected ? String(customCount) : "—"} context="On the selected app" />
        <StatCard title="Waiting on DNS" value={selected ? String(waitingCount) : "—"} context="Point DNS, then wait" />
      </div>

      {apps.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="mx-auto h-24 w-22 text-primary">
                <Globe className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No apps yet</EmptyTitle>
            <EmptyDescription>
              Install an app first — each one gets a free address.{" "}
              <Link to={`/app-platform/${serverId}/apps`} className="text-primary underline-offset-4 hover:underline">
                Applications
              </Link>
              {" · "}
              <Link to={`/app-platform/store?serverId=${serverId}`} className="text-primary underline-offset-4 hover:underline">
                Store
              </Link>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="space-y-2 max-w-md">
            <Label htmlFor="platform-domain-app">Which app?</Label>
            <Select value={selected} onValueChange={setAppId}>
              <SelectTrigger id="platform-domain-app" className="w-full">
                <SelectValue placeholder="Select an app" />
              </SelectTrigger>
              <SelectContent position="popper">
                {apps.map((a: any) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DataGrid
            table={table}
            recordCount={domains.length}
            emptyMessage={
              <Empty className="bg-transparent py-10">
                <EmptyHeader>
                  <EmptyTitle>No domains yet</EmptyTitle>
                  <EmptyDescription>This app will get a free address after it finishes installing.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            }
            tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
            tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
          >
            <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
              <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
                <FrameTitle>Domains</FrameTitle>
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

          <div className="space-y-2 max-w-xl">
            <Label htmlFor="platform-custom-domain">Add your own domain</Label>
            <div className="flex gap-2">
              <Input
                id="platform-custom-domain"
                placeholder="shop.com"
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void add()}
              />
              <Button disabled={!selected || adding || !hostname.trim()} onClick={() => void add()}>
                {adding ? "Adding…" : "Add"}
              </Button>
            </div>
          </div>

          <PlatformCustomDomainSetup
            server={server}
            waitingHostnames={setupHostnames}
            focusHostname={setupFocus}
          />
        </>
      )}
    </div>
  );
}
