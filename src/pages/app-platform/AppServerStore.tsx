import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { usePlatformServers, usePlatformStore } from "@/hooks/usePlatform";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHero } from "@/components/layouts/PageHero";
import { Badge } from "@/components/reui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Container, ExternalLink } from "lucide-react";
import { previewAppPlatformHostname, visibleEnvDefaults } from "@/lib/platformEnvDefaults";

export default function AppServerStore() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const serverId = params.get("serverId") || "";
  const { data: store } = usePlatformStore();
  const { data: serversData, isFetched, isError } = usePlatformServers();
  const servers = serversData?.servers ?? [];
  const target = servers.find((s: any) => s.id === serverId);
  const templates = store?.templates ?? [];
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [picked, setPicked] = useState<any>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [env, setEnv] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isError) {
      toast.error("Could not load servers. Stay on this page and retry.");
    }
  }, [isError]);

  useEffect(() => {
    if (!isFetched || isError) return;
    if (!serverId || !target) {
      navigate(servers.length === 0 ? "/app-platform/new" : "/app-platform", { replace: true });
      return;
    }
    if (target.status !== "ready" || target.stack_slug || (target.deploy_type && target.deploy_type !== "docker")) {
      navigate(`/app-platform/${target.id}/overview`, { replace: true });
    }
  }, [isFetched, isError, serverId, target, servers.length, navigate]);

  const categories = useMemo(() => {
    const set = new Set(templates.map((t: any) => t.category).filter(Boolean));
    return ["all", ...Array.from(set)];
  }, [templates]);

  const visible = templates.filter((t: any) => {
    if (category !== "all" && t.category !== category) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${t.name} ${t.slug} ${t.description || ""} ${(t.tags || []).join(" ")}`.toLowerCase().includes(q);
  });
  const featured = visible.filter((t: any) => t.featured);
  const rest = visible.filter((t: any) => !t.featured);

  const ramOk = !picked || !target || Number(target.min_ram_mb || 0) >= Number(picked.min_ram_mb || 0);

  const openTemplate = (t: any) => {
    setPicked(t);
    setName(t.name);
    setSlug(t.slug);
    setEnv(visibleEnvDefaults(t.env_schema));
  };

  const install = async () => {
    if (!picked || !serverId || !slug || !name) {
      toast.error("Pick a template, name, and slug");
      return;
    }
    if (!ramOk) {
      toast.error("This template needs more RAM than this server plan");
      return;
    }
    for (const field of picked.env_schema || []) {
      if (field.required && !field.generate && !field.derive && !String(env[field.name] || "").trim()) {
        toast.error(`${field.label || field.name} is required`);
        return;
      }
    }
    setBusy(true);
    try {
      const result = (await apiClient.post(`/platform/store/${picked.id}/install`, { serverId, slug, name, env })) as { app?: { id: string } };
      toast.success("Template install queued");
      navigate(result.app?.id
        ? `/app-platform/${serverId}/apps/${result.app.id}/overview`
        : `/app-platform/${serverId}/apps`);
    } catch (error: any) {
      toast.error(error?.message || "Install failed");
    } finally {
      setBusy(false);
    }
  };

  const TemplateCard = ({ t }: { t: any }) => (
    <button
      key={t.id}
      type="button"
      onClick={() => openTemplate(t)}
      className="border p-4 text-left border-border hover:border-primary/60 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">{t.name}</div>
        {t.docs_url && <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />}
      </div>
      <div className="text-xs text-muted-foreground">{t.category} · {t.min_ram_mb} MB RAM</div>
      <p className="mt-2 text-sm text-muted-foreground line-clamp-2">{t.description}</p>
      {Array.isArray(t.tags) && t.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {t.tags.slice(0, 4).map((tag: string) => <Badge key={tag} variant="secondary" className="text-[10px]">{tag}</Badge>)}
        </div>
      )}
    </button>
  );

  if (!isFetched || !target || target.status !== "ready" || target.stack_slug || (target.deploy_type && target.deploy_type !== "docker")) {
    return null;
  }

  return (
    <div className="space-y-8">
      <PageHero
        description={`Install a compose app onto ${target.label}. This catalog only installs on this server.`}
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Container className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      <section className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Input className="max-w-xs" placeholder="Search templates" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="rounded-md border bg-background px-3 py-2" value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => <option key={c} value={c}>{c === "all" ? "All categories" : c}</option>)}
          </select>
        </div>
        {featured.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs uppercase tracking-wide text-muted-foreground">Featured</h4>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((t: any) => <TemplateCard key={t.id} t={t} />)}
            </div>
          </div>
        )}
        <div className="space-y-2">
          {featured.length > 0 && <h4 className="text-xs uppercase tracking-wide text-muted-foreground">All templates</h4>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((t: any) => <TemplateCard key={t.id} t={t} />)}
          </div>
        </div>
      </section>

      <Sheet open={Boolean(picked)} onOpenChange={(open) => { if (!open) setPicked(null); }}>
        <SheetContent className="overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{picked?.name}</SheetTitle>
          </SheetHeader>
          <div className="space-y-3 px-4 pb-6">
            <p className="text-sm text-muted-foreground">{picked?.description}</p>
            {picked?.docs_url && (
              <a href={picked.docs_url} target="_blank" rel="noreferrer" className="text-xs text-primary underline-offset-4 hover:underline inline-flex items-center gap-1">
                Documentation <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <div className="space-y-1">
              <Label>Server</Label>
              <p className="text-sm">{target.label} · {target.min_ram_mb} MB</p>
            </div>
            {!ramOk && (
              <p className="text-sm text-destructive">This template needs {picked.min_ram_mb} MB; this server plan has {target.min_ram_mb} MB.</p>
            )}
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
            <Label>Slug</Label>
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} />
            {target.rdns_hostname && (
              <p className="text-xs text-muted-foreground font-mono">
                https://{previewAppPlatformHostname(slug, target.rdns_hostname)}
              </p>
            )}
            {(picked?.env_schema || []).map((field: any) => (
              field.generate || field.derive ? (
                <div key={field.name} className="space-y-1">
                  <Label>{field.label || field.name}</Label>
                  <p className="text-xs text-muted-foreground italic">
                    {field.derive === 'app_host'
                      ? `Set automatically to ${previewAppPlatformHostname(slug, target.rdns_hostname)}`
                      : field.derive
                        ? `Set automatically to https://${previewAppPlatformHostname(slug, target.rdns_hostname)}`
                        : 'Auto-generated on install'}
                  </p>
                </div>
              ) : (
                <div key={field.name} className="space-y-1">
                  <Label>{field.label || field.name}{field.required ? " *" : ""}</Label>
                  <Input
                    type={field.secret ? "password" : "text"}
                    value={env[field.name] || ""}
                    onChange={(e) => setEnv({ ...env, [field.name]: e.target.value })}
                  />
                </div>
              )
            ))}
            <Button className="w-full" disabled={busy || !ramOk} onClick={() => void install()}>
              {busy ? "Installing…" : "Install"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
