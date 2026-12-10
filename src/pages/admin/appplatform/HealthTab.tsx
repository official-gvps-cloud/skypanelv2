import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown } from "lucide-react";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";

type GithubAppInfo = {
  appId: string | null;
  slug: string | null;
  privateKeySet: boolean;
  webhookSecretSet: boolean;
  source: "database" | "environment" | "none";
};

export function HealthTab() {
  const qc = useQueryClient();
  const { data: health } = useQuery({
    queryKey: ["admin", "app-platform", "health"],
    queryFn: async () => await apiClient.get("/admin/app-platform/health") as any,
    refetchInterval: 30_000,
  });
  const { data: github } = useQuery({
    queryKey: ["admin", "app-platform", "github"],
    queryFn: async () => await apiClient.get("/admin/app-platform/github") as GithubAppInfo,
  });

  const [appId, setAppId] = useState("");
  const [slug, setSlug] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [savingGithub, setSavingGithub] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    if (github?.appId) setAppId(github.appId);
    if (github?.slug) setSlug(github.slug);
  }, [github?.appId, github?.slug]);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ["admin", "app-platform"] });
  };

  const resyncStackScript = async () => {
    try {
      const res = await apiClient.post("/admin/app-platform/stackscript/sync", {}) as { id: number };
      toast.success(`StackScript ${res.id} updated`);
      await qc.invalidateQueries({ queryKey: ["admin", "app-platform", "health"] });
    } catch (error: any) {
      toast.error(error?.message || "StackScript update failed");
    }
  };

  const clearQueued = async () => {
    setClearing(true);
    try {
      const res = await apiClient.post("/admin/app-platform/jobs/clear-queued", {}) as {
        cancelled?: number;
      };
      const cancelled = res.cancelled ?? 0;
      toast.success(cancelled === 1 ? "Cleared 1 queued job" : `Cleared ${cancelled} queued jobs`);
      setConfirmClear(false);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to clear queued jobs");
    } finally {
      setClearing(false);
    }
  };

  const saveGithub = async () => {
    const payload: { appId?: string; slug?: string; privateKey?: string; webhookSecret?: string } = {};
    if (appId.trim()) payload.appId = appId.trim();
    if (slug.trim()) payload.slug = slug.trim();
    if (privateKey.trim()) payload.privateKey = privateKey.trim();
    if (webhookSecret.trim()) payload.webhookSecret = webhookSecret.trim();
    if (!payload.appId && !payload.slug && !payload.privateKey && !payload.webhookSecret) {
      toast.error("Enter a GitHub App field to save");
      return;
    }
    setSavingGithub(true);
    try {
      await apiClient.put("/admin/app-platform/github", payload);
      toast.success("GitHub App credentials saved");
      setPrivateKey("");
      setWebhookSecret("");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save GitHub App credentials");
    } finally {
      setSavingGithub(false);
    }
  };

  const clientUrl = String(health?.clientUrl || "").replace(/\/+$/, "");
  const rdnsSourceLabel = health?.rdnsSource === "database"
    ? "Admin → Networking"
    : health?.rdnsSource === "environment"
      ? ".env seed (RDNS_BASE_DOMAIN)"
      : "not set";

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2">
        <Badge variant={health?.github?.configured ? "default" : "secondary"}>GitHub {health?.github?.configured ? "configured" : "incomplete"}</Badge>
        <Badge variant={health?.github?.appIdSet ? "default" : "secondary"}>appId</Badge>
        <Badge variant={health?.github?.privateKeySet ? "default" : "secondary"}>private key</Badge>
        <Badge variant={health?.github?.webhookSecretSet ? "default" : "secondary"}>webhook secret</Badge>
        <Badge variant={health?.github?.slug ? "default" : "secondary"}>slug {health?.github?.slug || "missing"}</Badge>
        <Badge variant={health?.panelUrlOk ? "default" : "destructive"}>CLIENT_URL {health?.panelUrlOk ? "public" : "fail-closed"}</Badge>
        <Badge variant={health?.rdnsOk ? "default" : "destructive"}>RDNS {health?.rdnsOk ? "ok" : "missing"}</Badge>
        <Badge variant={health?.agentBundlePresent ? "default" : "destructive"}>agent bundle {health?.agentBundlePresent ? "built" : "missing — run npm run agent:build"}</Badge>
        <Badge variant={health?.stackscriptOk ? "default" : "destructive"}>
          StackScript {health?.stackscriptOk ? health?.stackscript?.value?.id : "missing"}
        </Badge>
      </div>
      {health?.panelUrlError && <p className="text-destructive">{health.panelUrlError}</p>}

      <div className="rounded-lg max-w-xl space-y-3 border-l-2 border-l-primary/40 bg-card p-3 ring-1 ring-foreground/10">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">GitHub App</div>
          <Badge variant={github?.source === "database" ? "default" : "secondary"}>
            {github?.source === "database" ? "Admin-configured" : github?.source === "environment" ? "Environment" : "Not configured"}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Saved here immediately. Environment variables remain a fallback until you save.
        </p>
        <Collapsible>
          <CollapsibleTrigger className="flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline">
            Step-by-step GitHub App setup <ChevronDown className="h-3 w-3" />
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2 space-y-2 text-xs text-muted-foreground">
            <ol className="list-decimal space-y-2 pl-4">
              <li>Create a GitHub App at github.com/settings/apps/new. Do not create an OAuth App.</li>
              <li>
                URLs (from live CLIENT_URL{clientUrl ? `: ${clientUrl}` : ""}):
                <ul className="mt-1 list-disc pl-4 font-mono">
                  <li>Setup: {clientUrl || "{CLIENT_URL}"}/app-platform/github/callback</li>
                  <li>Webhook: {clientUrl || "{CLIENT_URL}"}/api/platform/github/webhook</li>
                  <li>Homepage: {clientUrl || "{CLIENT_URL}"}</li>
                </ul>
              </li>
              <li>Permissions: Contents (read), Metadata (read). Subscribe to installation and push. The handler also uses installation deleted/suspend.</li>
              <li>Paste App ID, slug (from the public app URL), PEM, and webhook secret below. Secrets are never echoed back.</li>
              <li>Customers connect from the App Platform Overview GitHub card (signed state).</li>
              <li>Common failures: webhook HMAC needs the raw body; Setup URL mismatch; slug vs name; PEM must be BEGIN RSA PRIVATE KEY or BEGIN PRIVATE KEY.</li>
            </ol>
          </CollapsibleContent>
        </Collapsible>
        <div className="space-y-1">
          <Label htmlFor="github-app-id">App ID</Label>
          <Input id="github-app-id" value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="123456" disabled={savingGithub} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="github-app-slug">Slug</Label>
          <Input id="github-app-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="skypanel" disabled={savingGithub} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="github-app-pem">
            Private key PEM {github?.privateKeySet ? <span className="font-normal text-muted-foreground">(configured — leave blank to keep)</span> : null}
          </Label>
          <Textarea
            id="github-app-pem"
            className="min-h-28 font-mono text-xs"
            value={privateKey}
            onChange={(e) => setPrivateKey(e.target.value)}
            placeholder={github?.privateKeySet ? "•••••••• (unchanged)" : "-----BEGIN RSA PRIVATE KEY-----"}
            disabled={savingGithub}
            autoComplete="off"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="github-app-webhook">
            Webhook secret {github?.webhookSecretSet ? <span className="font-normal text-muted-foreground">(configured — leave blank to keep)</span> : null}
          </Label>
          <Input
            id="github-app-webhook"
            type="password"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder={github?.webhookSecretSet ? "•••••••• (unchanged)" : "Webhook secret"}
            disabled={savingGithub}
            autoComplete="off"
          />
        </div>
        <Button size="sm" onClick={() => void saveGithub()} disabled={savingGithub}>
          Save GitHub App
        </Button>
      </div>

      <div className="rounded-lg max-w-xl space-y-3 border-l-2 border-l-primary/40 bg-card p-3 ring-1 ring-foreground/10">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">rDNS base domain</div>
        <p className="text-xs text-muted-foreground">
          Read-only here. Edit lives on Admin → Networking. <code className="font-mono">RDNS_BASE_DOMAIN</code> in .env is seed/fallback until Networking is saved.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="font-mono text-sm">{health?.rdnsBaseDomain || "not set"}</code>
          <Badge variant={health?.rdnsOk ? "default" : "destructive"}>{rdnsSourceLabel}</Badge>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/compute/networking?tab=rdns">Open Admin → Networking</Link>
        </Button>
        {health?.rdnsBaseDomain && (
          <p className="text-xs text-muted-foreground">
            App hostnames become slug.hyphenated-ipv4.{health.rdnsBaseDomain}.
          </p>
        )}
      </div>

      <div className="flex items-center gap-3">
        <p>StackScript id {health?.stackscript?.value?.id || "none"} · last upsert {health?.stackscript?.value?.updatedAt || health?.stackscript?.updated_at || "never"}</p>
        <Button size="sm" variant="outline" onClick={() => void resyncStackScript()}>Update existing StackScript</Button>
      </div>
      <p>GitHub installations: {health?.installationCount ?? 0}</p>
      <div className="flex items-center gap-3">
        <p>Queue depth: {health?.queueDepth ?? 0} queued job(s)</p>
        <Button
          size="sm"
          variant="destructive"
          disabled={!health?.queueDepth || clearing}
          onClick={() => setConfirmClear(true)}
        >
          Clear queued
        </Button>
      </div>
      <div className="space-y-1">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">Servers by status</div>
        {(health?.serversByStatus ?? []).map((row: any) => (
          <div key={row.status}>{row.status}: {row.n}</div>
        ))}
        {(health?.serversByStatus ?? []).length === 0 && <p className="text-muted-foreground">No servers yet.</p>}
      </div>
      <ConfirmationDialog
        isOpen={confirmClear}
        onClose={() => {
          if (!clearing) setConfirmClear(false);
        }}
        title="Clear all queued jobs?"
        description="Only waiting jobs are cancelled. Jobs already running on an agent keep going. Related queued deployments are cancelled so apps do not stay stuck deploying."
        confirmText={clearing ? "Clearing..." : "Clear queued"}
        variant="destructive"
        onConfirm={() => void clearQueued()}
        isLoading={clearing}
      />
    </div>
  );
}
