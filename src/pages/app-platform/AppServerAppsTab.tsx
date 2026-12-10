import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { AppHealthBadge, PlatformAppStatus } from "@/lib/platformStatus";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Frame, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/shared/frame";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Badge } from "@/components/reui/badge";
import { Plus, Terminal } from "lucide-react";
import {
  platformKeys,
  usePlatformApps,
  usePlatformGithub,
  usePlatformGithubBranches,
  usePlatformGithubRepos,
  usePlatformStore,
} from "@/hooks/usePlatform";
import { GithubConnectCard } from "@/components/AppServers/GithubConnectCard";
import { previewAppPlatformHostname, visibleEnvDefaults } from "@/lib/platformEnvDefaults";
import { PortRowsEditor } from "@/components/AppServers/PortRowsEditor";
import type { PortRowValue } from "@/lib/platformPortRows";
import { portRowsToPayload } from "@/lib/platformPortRows";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

type AppRow = {
  id: string;
  name: string;
  slug: string;
  kind: string;
  status: string;
  primary_hostname?: string | null;
};

export default function AppServerAppsTab({ server }: { server: any }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data } = usePlatformApps(server.id);
  const apps = (data?.apps ?? []) as AppRow[];
  // Batched, not continuously polled — a full-page health sweep on every list
  // view is a live agent job per row; refetch once per visit rather than
  // hammering the agent the way the single-app Overview tab's 30s poll does.
  const healthQueries = useQueries({
    queries: apps
      .filter((a) => a.status === "running")
      .map((a) => ({
        queryKey: platformKeys.health(a.id),
        queryFn: async () => (await apiClient.get(`/platform/apps/${a.id}/health`)) as { health: string },
        staleTime: 60_000,
      })),
  });
  const healthByAppId = new Map(
    apps.filter((a) => a.status === "running").map((a, i) => [a.id, healthQueries[i]?.data?.health]),
  );
  const { data: github } = usePlatformGithub();
  const { data: reposData } = usePlatformGithubRepos(Boolean(github?.installation));
  const { data: store } = usePlatformStore();
  const storeTemplates = (store?.templates ?? []) as any[];
  const [sheetOpen, setSheetOpen] = useState(false);
  const kindOptions = !server.stack_slug
    ? [
        { value: "store", label: "Store template" },
        { value: "image", label: "Docker image (advanced)" },
        { value: "git", label: "Git (needs GitHub)" },
      ]
    : [
        { value: "git", label: "Git (needs GitHub)" },
        { value: "image", label: "Docker image (advanced)" },
      ];
  const [kind, setKind] = useState(kindOptions[0].value);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [image, setImage] = useState("");
  const [registryUser, setRegistryUser] = useState("");
  const [registryPassword, setRegistryPassword] = useState("");
  const [webPort, setWebPort] = useState("80");
  const [extraPortRows, setExtraPortRows] = useState<PortRowValue[]>([]);
  const [gitRepo, setGitRepo] = useState("");
  const [gitBranch, setGitBranch] = useState("main");
  const [dockerfilePath, setDockerfilePath] = useState("Dockerfile");
  const [webService, setWebService] = useState("");
  const [envText, setEnvText] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [storeQuery, setStoreQuery] = useState("");
  const [storeEnv, setStoreEnv] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const pickedTemplate = storeTemplates.find((t) => t.id === templateId);
  const visibleTemplates = storeTemplates.filter((t) => {
    const q = storeQuery.trim().toLowerCase();
    if (!q) return true;
    return `${t.name} ${t.slug} ${t.description || ""} ${(t.tags || []).join(" ")}`.toLowerCase().includes(q);
  });
  const ramOk =
    !pickedTemplate ||
    Number(server.min_ram_mb || 0) >= Number(pickedTemplate.min_ram_mb || 0);
  const repos = reposData?.repos ?? [];
  const selectedRepo = useMemo(() => {
    const match = repos.find((r: any) => (r.clone_url || `https://github.com/${r.full_name}.git`) === gitRepo);
    return match?.full_name as string | undefined;
  }, [repos, gitRepo]);
  const { data: branchesData } = usePlatformGithubBranches(kind === "git" ? selectedRepo : undefined);

  const parseEnv = (raw: string) => {
    const env: Record<string, string> = {};
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const idx = trimmed.indexOf("=");
      env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1);
    }
    return env;
  };

  const refresh = () => qc.invalidateQueries({ queryKey: platformKeys.apps(server.id) });

  const create = async () => {
    setBusy(true);
    try {
      if (kind === "store") {
        if (!pickedTemplate || !slug || !name) {
          toast.error("Pick a template, name, and slug");
          return;
        }
        if (!ramOk) {
          toast.error("This template needs more RAM than this server plan");
          return;
        }
        for (const field of pickedTemplate.env_schema || []) {
          if (field.required && !field.generate && !field.derive && !String(storeEnv[field.name] || "").trim()) {
            toast.error(`${field.label || field.name} is required`);
            return;
          }
        }
        const result = (await apiClient.post(`/platform/store/${pickedTemplate.id}/install`, {
          serverId: server.id,
          slug,
          name,
          env: storeEnv,
        })) as { app?: { id: string } };
        toast.success("Template install queued");
        if (result.app?.id) {
          setSheetOpen(false);
          navigate(`/app-platform/${server.id}/apps/${result.app.id}/overview`);
          return;
        }
      } else {
        if (kind === "git" && !webService.trim()) {
          toast.error("Web service is required for Git deploys with more than one compose service");
          return;
        }
        const port = Number(webPort);
        if (kind === "image" && (!Number.isInteger(port) || port < 1 || port > 65535)) {
          toast.error("Port must be a number between 1 and 65535");
          return;
        }
        if (kind === "image" && registryUser.trim() && !registryPassword) {
          toast.error("Enter the registry password, or clear the username for a public image");
          return;
        }
        await apiClient.post(`/platform/servers/${server.id}/apps`, {
          kind,
          name,
          slug,
          image: kind === "image" ? image.trim() : undefined,
          gitRepo: kind === "git" ? gitRepo : undefined,
          gitBranch: kind === "git" ? gitBranch : undefined,
          dockerfilePath: kind === "git" ? dockerfilePath : undefined,
          webService: webService.trim() || undefined,
          webPort: kind === "image" ? port : undefined,
          extraPorts: kind === "image" ? portRowsToPayload(extraPortRows) : undefined,
          registryUser: kind === "image" && registryUser.trim() ? registryUser.trim() : undefined,
          registryPassword: kind === "image" && registryUser.trim() ? registryPassword : undefined,
          env: parseEnv(envText),
        });
        toast.success("App deploy queued");
      }
      setName("");
      setSlug("");
      setTemplateId("");
      setStoreEnv({});
      setImage("");
      setRegistryUser("");
      setRegistryPassword("");
      setWebPort("80");
      setExtraPortRows([]);
      setSheetOpen(false);
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || "Failed to create app");
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<ColumnDef<AppRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataGridColumnHeader title="App" column={column} />,
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.name}</div>
            <div className="font-mono text-xs text-muted-foreground">{row.original.primary_hostname || row.original.slug}</div>
          </div>
        ),
      },
      {
        accessorKey: "kind",
        header: ({ column }) => <DataGridColumnHeader title="Kind" column={column} />,
        cell: ({ row }) => <Badge variant="secondary">{row.original.kind}</Badge>,
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
        cell: ({ row }) => <PlatformAppStatus status={row.original.status} />,
      },
      {
        id: "health",
        header: () => "Health",
        cell: ({ row }) => (
          row.original.status === "running"
            ? <AppHealthBadge health={healthByAppId.get(row.original.id)} />
            : <span className="text-xs text-muted-foreground">—</span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
            {row.original.status === "running" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate(`/app-platform/${server.id}/apps/${row.original.id}/terminal`)}
              >
                <Terminal className="mr-1 h-3 w-3" />
                Open terminal
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void apiClient.post(`/platform/apps/${row.original.id}/deploy`, {}).then(refresh)}
            >
              Redeploy
            </Button>
            {row.original.status === "stopped" ? (
              <Button size="sm" variant="outline" onClick={() => void apiClient.post(`/platform/apps/${row.original.id}/start`, {}).then(refresh)}>Start</Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => void apiClient.post(`/platform/apps/${row.original.id}/stop`, {}).then(refresh)}>Stop</Button>
            )}
          </div>
        ),
      },
    ],
    [refresh, healthByAppId, navigate, server.id],
  );

  const table = useReactTable({
    data: apps,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (row) => row.id,
    initialState: { pagination: { pageSize: 10 } },
    state: { sorting },
    onSortingChange: setSorting,
  });

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger asChild>
            <Button disabled={server.status !== "ready"}>
              <Plus className="mr-2 h-4 w-4" />
              New app
            </Button>
          </SheetTrigger>
          <SheetContent className="overflow-y-auto sm:max-w-lg">
            <SheetHeader>
              <SheetTitle>New app</SheetTitle>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              {kind === "git" && <GithubConnectCard returnTo={`/app-platform/${server.id}/apps`} />}
              <div className="grid gap-2">
                <Label>Kind</Label>
                <select className="rounded-md border bg-background px-3 py-2" value={kind} onChange={(e) => setKind(e.target.value)}>
                  {kindOptions.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
                {kind === "store" && (
                  <>
                    <Label>Template</Label>
                    <Input
                      placeholder="Search store templates"
                      value={storeQuery}
                      onChange={(e) => setStoreQuery(e.target.value)}
                    />
                    <select
                      className="rounded-md border bg-background px-3 py-2"
                      value={templateId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setTemplateId(id);
                        const t = storeTemplates.find((row) => row.id === id);
                        if (t) {
                          setName(t.name);
                          setSlug(t.slug);
                          setStoreEnv(visibleEnvDefaults(t.env_schema));
                        }
                      }}
                    >
                      <option value="">Select a template</option>
                      {visibleTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {t.category} · {t.min_ram_mb} MB
                        </option>
                      ))}
                    </select>
                    {pickedTemplate?.description && (
                      <p className="text-sm text-muted-foreground">{pickedTemplate.description}</p>
                    )}
                    {!ramOk && pickedTemplate && (
                      <p className="text-sm text-destructive">
                        This template needs {pickedTemplate.min_ram_mb} MB; this server plan has {server.min_ram_mb} MB.
                      </p>
                    )}
                    <Link
                      to={`/app-platform/store?serverId=${server.id}`}
                      className="text-xs text-primary underline-offset-4 hover:underline"
                    >
                      Browse this server's template store
                    </Link>
                  </>
                )}
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
                <Label>Slug</Label>
                <Input value={slug} onChange={(e) => setSlug(e.target.value)} />
                {server.rdns_hostname && (
                  <p className="text-xs text-muted-foreground font-mono">
                    https://{previewAppPlatformHostname(slug, server.rdns_hostname)}
                  </p>
                )}
                {kind === "image" && (
                  <>
                    <Label>Image</Label>
                    <Input value={image} onChange={(e) => setImage(e.target.value)} placeholder="nginx:latest" />
                    <p className="text-xs text-muted-foreground">
                      Any registry — public or private. Include the tag (defaults may vary).
                    </p>
                    <Collapsible className="space-y-2">
                      <CollapsibleTrigger className="text-xs text-primary underline-offset-4 hover:underline">
                        Private registry
                      </CollapsibleTrigger>
                      <CollapsibleContent className="space-y-2">
                        <div className="grid gap-2">
                          <Label>Registry username</Label>
                          <Input
                            autoComplete="off"
                            value={registryUser}
                            onChange={(e) => setRegistryUser(e.target.value)}
                            placeholder="Only needed for private images"
                          />
                          <Label>Registry password / token</Label>
                          <Input
                            type="password"
                            autoComplete="new-password"
                            value={registryPassword}
                            onChange={(e) => setRegistryPassword(e.target.value)}
                          />
                          <p className="text-xs text-muted-foreground">
                            Used once for <code>docker login</code> at deploy time and stored encrypted.
                          </p>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                    <Label>Port your app listens on</Label>
                    <Input
                      inputMode="numeric"
                      value={webPort}
                      onChange={(e) => setWebPort(e.target.value)}
                      placeholder="80"
                    />
                    <p className="text-xs text-muted-foreground">
                      Caddy proxies https://{previewAppPlatformHostname(slug, server.rdns_hostname)} to this container port.
                    </p>
                    <Collapsible className="space-y-2">
                      <CollapsibleTrigger className="text-xs text-primary underline-offset-4 hover:underline">
                        Extra ports (advanced)
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <PortRowsEditor rows={extraPortRows} onChange={setExtraPortRows} webService={webService.trim() || "app"} />
                      </CollapsibleContent>
                    </Collapsible>
                  </>
                )}
                {kind === "git" && (
                  <>
                    <Label>GitHub repo</Label>
                    {github?.installation && repos.length > 0 ? (
                      <select
                        className="rounded-md border bg-background px-3 py-2"
                        value={gitRepo}
                        onChange={(e) => {
                          setGitRepo(e.target.value);
                          const repo = repos.find((r: any) => (r.clone_url || `https://github.com/${r.full_name}.git`) === e.target.value);
                          if (repo?.default_branch) setGitBranch(repo.default_branch);
                        }}
                      >
                        <option value="">Select repository</option>
                        {repos.map((r: any) => {
                          const url = r.clone_url || `https://github.com/${r.full_name}.git`;
                          return <option key={url} value={url}>{r.full_name || url}</option>;
                        })}
                      </select>
                    ) : (
                      <p className="text-sm text-muted-foreground">Connect the GitHub App above to pick a repository. PATs are not supported.</p>
                    )}
                    <Label>Branch</Label>
                    {(branchesData?.branches || []).length > 0 ? (
                      <select className="rounded-md border bg-background px-3 py-2" value={gitBranch} onChange={(e) => setGitBranch(e.target.value)}>
                        {(branchesData?.branches || []).map((b: any) => <option key={b.name} value={b.name}>{b.name}</option>)}
                      </select>
                    ) : (
                      <Input value={gitBranch} onChange={(e) => setGitBranch(e.target.value)} />
                    )}
                    <p className="text-xs text-muted-foreground">Auto-deploy on push runs for this branch only.</p>
                    <Label>Dockerfile path</Label>
                    <Input value={dockerfilePath} onChange={(e) => setDockerfilePath(e.target.value)} />
                  </>
                )}
                {kind === "store" && (pickedTemplate?.env_schema || []).map((field: any) => (
                  field.generate || field.derive ? (
                    <div key={field.name} className="space-y-1">
                      <Label>{field.label || field.name}</Label>
                      <p className="text-xs text-muted-foreground italic">
                        {field.derive === "app_host"
                          ? `Set automatically to ${previewAppPlatformHostname(slug, server.rdns_hostname)}`
                          : field.derive
                            ? `Set automatically to https://${previewAppPlatformHostname(slug, server.rdns_hostname)}`
                            : "Auto-generated on install"}
                      </p>
                    </div>
                  ) : (
                    <div key={field.name} className="space-y-1">
                      <Label>{field.label || field.name}{field.required ? " *" : ""}</Label>
                      <Input
                        type={field.secret ? "password" : "text"}
                        value={storeEnv[field.name] || ""}
                        onChange={(e) => setStoreEnv({ ...storeEnv, [field.name]: e.target.value })}
                      />
                    </div>
                  )
                ))}
                {kind !== "store" && (
                  <>
                    <Label>Web service{kind === "git" ? " *" : " (optional)"}</Label>
                    <Input value={webService} onChange={(e) => setWebService(e.target.value)} placeholder="app (default) — required for Git compose files with more than one service" required={kind === "git"} />
                  </>
                )}
                {kind !== "store" && (
                  <>
                    <Label>Env (KEY=value per line)</Label>
                    <textarea className="min-h-24 rounded-md border bg-background p-2 font-mono text-xs" value={envText} onChange={(e) => setEnvText(e.target.value)} />
                  </>
                )}
                <Button
                  disabled={busy || server.status !== "ready" || (kind === "store" && !ramOk) || (kind === "git" && !webService.trim())}
                  onClick={() => void create()}
                >
                  {kind === "store" ? (busy ? "Installing…" : "Install from store") : "Deploy app"}
                </Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>
      </div>
      <DataGrid
        table={table}
        recordCount={apps.length}
        onRowClick={(row) => navigate(`/app-platform/${server.id}/apps/${row.id}/overview`)}
        emptyMessage={
          <Empty className="bg-transparent py-10">
            <EmptyHeader>
              <EmptyTitle>No apps yet</EmptyTitle>
              <EmptyDescription>Install a store template on this server, or deploy from Git or an image.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
        tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
        tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
      >
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
            <FrameTitle>Applications</FrameTitle>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 tabular-nums">
              {apps.length}
            </Badge>
          </FrameHeader>
          <FramePanel className="p-0 shadow-none">
            <DataGridScrollArea>
              <DataGridTable />
            </DataGridScrollArea>
          </FramePanel>
          <FrameFooter className="py-3 px-4 border-t border-border">
            <DataGridPagination sizes={[10, 20, 50]} />
          </FrameFooter>
        </Frame>
      </DataGrid>
    </div>
  );
}
