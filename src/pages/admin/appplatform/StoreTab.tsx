import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Frame, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/shared/frame";
import { Badge } from "@/components/reui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Plus, RefreshCw, Trash2, X } from "lucide-react";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";

type PortRow = { service: string; target: string; published: string; protocol: string };

const emptyPort = (): PortRow => ({ service: "app", target: "80", published: "", protocol: "tcp" });
const EMPTY_TEMPLATES: any[] = [];

const emptyForm = {
  slug: "",
  name: "",
  category: "Apps",
  install_type: "compose",
  icon: "",
  docs_url: "",
  description: "",
  compose_yaml: "services:\n  app:\n    image: nginx:alpine\n",
  extraPorts: [emptyPort()] as PortRow[],
  env_schema: "[]",
  min_ram_mb: "512",
  featured: false,
  tags: [] as string[],
};

function portsFromTemplate(t: any): PortRow[] {
  if (Array.isArray(t.extra_ports) && t.extra_ports.length) {
    return t.extra_ports.map((p: any) => ({
      service: String(p.service || ""),
      target: String(p.target ?? ""),
      published: p.published == null || p.published === "" ? "" : String(p.published),
      protocol: p.protocol === "udp" ? "udp" : "tcp",
    }));
  }
  if (t.web_service || t.web_port) {
    return [{ service: t.web_service || "app", target: String(t.web_port || 80), published: "", protocol: "tcp" }];
  }
  return [emptyPort()];
}

export function StoreTab() {
  const qc = useQueryClient();
  const { data: templatesData } = useQuery({
    queryKey: ["admin", "app-platform", "templates"],
    queryFn: async () => await apiClient.get("/admin/app-platform/templates") as { templates: any[] },
  });
  const templates = templatesData?.templates?.length ? templatesData.templates : EMPTY_TEMPLATES;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState(emptyForm);
  const [tagDraft, setTagDraft] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "archived">("all");

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin", "app-platform", "templates"] });

  const categories = useMemo(
    () => [...new Set(templates.map((t: any) => t.category).filter(Boolean))].sort(),
    [templates],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t: any) => {
      const matchesQ =
        !q ||
        [t.name, t.slug, t.category, ...(Array.isArray(t.tags) ? t.tags : [])]
          .join(" ")
          .toLowerCase()
          .includes(q);
      const matchesC = categoryFilter === "all" || t.category === categoryFilter;
      const matchesS = statusFilter === "all" || (statusFilter === "archived" ? !t.is_active : t.is_active);
      return matchesQ && matchesC && matchesS;
    });
  }, [templates, search, categoryFilter, statusFilter]);

  const resetBuiltins = async () => {
    setResetting(true);
    try {
      const res = await apiClient.post("/admin/app-platform/templates/reset-builtin", {}) as { synced: number; skipped: string[] };
      toast.success(`Reset ${res.synced} built-in templates${res.skipped?.length ? ` (${res.skipped.length} skipped)` : ""}`);
      if (res.skipped?.length) console.warn("Skipped templates:", res.skipped);
      setResetOpen(false);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Reset failed");
    } finally {
      setResetting(false);
    }
  };

  const openCreate = () => { setForm(emptyForm); setEditing(null); setSaveError(""); setSheetOpen(true); };
  const openEdit = (t: any) => {
    setForm({
      slug: t.slug,
      name: t.name,
      category: t.category || "Apps",
      install_type: "compose",
      icon: t.icon || "",
      docs_url: t.docs_url || "",
      description: t.description || "",
      compose_yaml: t.compose_yaml || emptyForm.compose_yaml,
      extraPorts: portsFromTemplate(t),
      env_schema: JSON.stringify(t.env_schema || [], null, 2),
      min_ram_mb: String(t.min_ram_mb || 512),
      featured: Boolean(t.featured),
      tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
    });
    setEditing(t);
    setSaveError("");
    setSheetOpen(true);
  };

  const save = async () => {
    setSaveError("");
    let envSchema: unknown;
    try {
      envSchema = JSON.parse(form.env_schema || "[]");
    } catch (err: any) {
      setSaveError(`env_schema is not valid JSON: ${err?.message || err}`);
      return;
    }
    try {
      const extra_ports = form.extraPorts
        .filter((p) => p.service.trim() && p.target.trim())
        .map((p) => ({
          service: p.service.trim(),
          target: Number(p.target),
          published: p.published.trim() ? Number(p.published) : null,
          protocol: p.protocol === "udp" ? "udp" : "tcp",
        }));
      const primary = extra_ports[0];
      const payload = {
        slug: form.slug,
        name: form.name,
        category: form.category,
        install_type: "compose",
        icon: form.icon || null,
        docs_url: form.docs_url || null,
        description: form.description,
        compose_yaml: form.compose_yaml,
        web_service: primary?.service || null,
        web_port: primary?.target || null,
        extra_ports,
        env_schema: envSchema,
        min_ram_mb: Number(form.min_ram_mb),
        ports: extra_ports.map((p) => p.target),
        featured: form.featured,
        tags: form.tags,
      };
      if (editing) {
        await apiClient.patch(`/admin/app-platform/templates/${editing.id}`, payload);
        toast.success("Template updated");
      } else {
        await apiClient.post("/admin/app-platform/templates", payload);
        toast.success("Template created");
      }
      setSheetOpen(false);
      await invalidate();
    } catch (error: any) {
      setSaveError(error?.message || "Save failed");
      toast.error(error?.message || "Save failed");
    }
  };

  const clone = async (t: any) => {
    try {
      const res = await apiClient.post(`/admin/app-platform/templates/${t.id}/clone`, {}) as { template: any };
      toast.success(`Cloned as v${res.template.version}`);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Clone failed");
    }
  };

  const archive = async (t: any) => {
    try {
      await apiClient.delete(`/admin/app-platform/templates/${t.id}`);
      toast.success("Template archived");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Archive failed");
    }
  };

  const restore = async (t: any) => {
    try {
      await apiClient.post(`/admin/app-platform/templates/${t.id}/restore`, {});
      toast.success("Template restored");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Restore failed");
    }
  };

  const hardDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/admin/app-platform/templates/${target.id}/permanent`);
      toast.success("Template deleted");
      setDeleteTarget(null);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  const columns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: "name",
      header: ({ column }) => <DataGridColumnHeader title="Template" column={column} />,
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.name}</div>
          <div className="font-mono text-xs text-muted-foreground">{row.original.slug} · v{row.original.version}</div>
        </div>
      ),
    },
    {
      accessorKey: "category",
      header: ({ column }) => <DataGridColumnHeader title="Category" column={column} />,
    },
    {
      accessorKey: "is_builtin",
      header: ({ column }) => <DataGridColumnHeader title="Source" column={column} />,
      cell: ({ row }) => <Badge variant={row.original.is_builtin ? "outline" : "default"}>{row.original.is_builtin ? "built-in" : "custom"}</Badge>,
    },
    {
      accessorKey: "featured",
      header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
      cell: ({ row }) => (
        <div className="flex gap-1">
          {row.original.featured && <Badge variant="default">featured</Badge>}
          <Badge variant={row.original.is_active ? "secondary" : "outline"}>{row.original.is_active ? "active" : "archived"}</Badge>
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => {
        const t = row.original;
        return (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => openEdit(t)}>Edit</Button>
            <Button size="sm" variant="outline" onClick={() => void clone(t)}>Clone</Button>
            {t.is_active ? (
              <Button size="sm" variant="outline" onClick={() => void archive(t)}>Archive</Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => void restore(t)}>Restore</Button>
            )}
            <Button size="sm" variant="destructive" onClick={() => setDeleteTarget(t)}>Delete</Button>
          </div>
        );
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const table = useReactTable({
    data: filtered,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (row) => row.id,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="w-56"
            placeholder="Search name, slug, tag…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="border bg-background px-3 py-2 text-sm"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            className="border bg-background px-3 py-2 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "archived")}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={resetting} onClick={() => setResetOpen(true)}>
            <RefreshCw className={`mr-2 h-4 w-4 ${resetting ? "animate-spin" : ""}`} />
            Reset built-ins to defaults
          </Button>
          <Button onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" />
            New template
          </Button>
        </div>
      </div>
      <DataGrid
        table={table}
        recordCount={filtered.length}
        emptyMessage={
          <Empty className="bg-transparent py-10">
            <EmptyHeader>
              <EmptyTitle>{templates.length > 0 ? "No templates match the current filters" : "No templates"}</EmptyTitle>
              <EmptyDescription>
                {templates.length > 0 ? "Adjust the search or filters above." : "Reset built-ins to defaults or create a custom template."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
        tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
        tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
      >
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
            <FrameTitle>Store templates</FrameTitle>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 tabular-nums">
              {filtered.length}{filtered.length !== templates.length ? ` of ${templates.length}` : ""}
            </Badge>
          </FrameHeader>
          <FramePanel className="p-0 shadow-none">
            <DataGridScrollArea><DataGridTable /></DataGridScrollArea>
          </FramePanel>
          <FrameFooter className="py-3 px-4 border-t border-border" />
        </Frame>
      </DataGrid>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>{editing ? "Edit template" : "New template"}</SheetTitle>
          </SheetHeader>
          <div className="space-y-3 px-4 pb-6">
            {editing?.is_builtin && (
              <div className="rounded-md border border-border border-l-2 border-l-[var(--warning)] bg-card px-3 py-2 text-xs text-foreground">
                Built-in template — your edits are saved to the database and persist across reboots.
                &quot;Reset built-ins to defaults&quot; will discard them and restore the file defaults.
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <Input placeholder="slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} disabled={Boolean(editing)} />
              <Input placeholder="category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </div>
            <Input placeholder="icon (emoji or short code, optional)" value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} />
            <Input placeholder="docs URL" value={form.docs_url} onChange={(e) => setForm({ ...form, docs_url: e.target.value })} />
            <Input placeholder="description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />

            <Label>Compose YAML</Label>
            <textarea className="w-full min-h-48 border bg-background p-2 font-mono text-xs" value={form.compose_yaml} onChange={(e) => setForm({ ...form, compose_yaml: e.target.value })} />
            <Label>Published ports (loopback). First row is the Caddy primary.</Label>
            <div className="space-y-2">
              {form.extraPorts.map((row, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_5rem_5rem_4.5rem_auto] gap-2 items-center">
                  <Input
                    placeholder={idx === 0 ? "Caddy service" : "service"}
                    value={row.service}
                    onChange={(e) => {
                      const extraPorts = [...form.extraPorts];
                      extraPorts[idx] = { ...row, service: e.target.value };
                      setForm({ ...form, extraPorts });
                    }}
                  />
                  <Input
                    placeholder="port"
                    value={row.target}
                    onChange={(e) => {
                      const extraPorts = [...form.extraPorts];
                      extraPorts[idx] = { ...row, target: e.target.value };
                      setForm({ ...form, extraPorts });
                    }}
                  />
                  <Input
                    placeholder="host"
                    value={row.published}
                    onChange={(e) => {
                      const extraPorts = [...form.extraPorts];
                      extraPorts[idx] = { ...row, published: e.target.value };
                      setForm({ ...form, extraPorts });
                    }}
                  />
                  <select
                    className="border bg-background px-2 py-2 text-sm"
                    value={row.protocol}
                    onChange={(e) => {
                      const extraPorts = [...form.extraPorts];
                      extraPorts[idx] = { ...row, protocol: e.target.value };
                      setForm({ ...form, extraPorts });
                    }}
                  >
                    <option value="tcp">tcp</option>
                    <option value="udp">udp</option>
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={form.extraPorts.length === 1}
                    onClick={() => setForm({ ...form, extraPorts: form.extraPorts.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setForm({ ...form, extraPorts: [...form.extraPorts, { service: "", target: "", published: "", protocol: "tcp" }] })}
              >
                <Plus className="mr-1 h-3 w-3" /> Add port
              </Button>
            </div>

            <Label>Tags</Label>
            <div className="flex flex-wrap items-center gap-2">
              {form.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="gap-1">
                  {tag}
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => setForm({ ...form, tags: form.tags.filter((t) => t !== tag) })}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              <Input
                className="min-w-44 flex-1"
                placeholder="add tag, press Enter"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const tag = tagDraft.trim().toLowerCase();
                  if (tag && !form.tags.some((t) => t.toLowerCase() === tag)) {
                    setForm({ ...form, tags: [...form.tags, tag] });
                  }
                  setTagDraft("");
                }}
              />
            </div>

            <Label>env_schema JSON</Label>
            <textarea className="w-full min-h-24 border bg-background p-2 font-mono text-xs" value={form.env_schema} onChange={(e) => setForm({ ...form, env_schema: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="min RAM (MB)" value={form.min_ram_mb} onChange={(e) => setForm({ ...form, min_ram_mb: e.target.value })} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} /> Featured
              </label>
            </div>
            {saveError && (
              <div className="border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs whitespace-pre-wrap text-destructive">
                {saveError}
              </div>
            )}
            <Button className="w-full" onClick={() => void save()}>{editing ? "Save template" : "Create template"}</Button>
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmationDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title={
          deleteTarget
            ? `Permanently delete "${deleteTarget.name}"?`
            : "Permanently delete template?"
        }
        description={
          deleteTarget
            ? `Irreversibly remove ${deleteTarget.slug} v${deleteTarget.version} from the catalog. Installed apps keep running.${
                deleteTarget.is_builtin
                  ? " This is a built-in: Reset built-ins to defaults (or the next boot seed) can recreate it."
                  : ""
              }`
            : "This cannot be undone."
        }
        confirmText={deleting ? "Deleting..." : "Delete permanently"}
        variant="destructive"
        onConfirm={() => void hardDelete()}
        isLoading={deleting}
      />

      <ConfirmationDialog
        isOpen={resetOpen}
        onClose={() => {
          if (!resetting) setResetOpen(false);
        }}
        title="Reset built-in templates to file defaults?"
        description="Every built-in row is overwritten with the in-code catalog defaults (name, description, compose YAML, env schema, ports, tags, featured) and the catalog's version is made active — older versions of the same slug are archived. Admin edits to built-in templates are discarded. Custom templates and installed apps are not touched."
        confirmText={resetting ? "Resetting..." : "Reset built-ins"}
        variant="destructive"
        onConfirm={() => void resetBuiltins()}
        isLoading={resetting}
      />
    </div>
  );
}
