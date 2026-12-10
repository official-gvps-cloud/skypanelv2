import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useEnhanceAdminStatus, useEnhanceAdminCredentials, useEnhanceAdminSubscriptionHealth, enhanceAdminKeys } from "@/hooks/useEnhanceAdmin";
import { apiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Globe, RefreshCw, AlertTriangle, KeyRound } from "lucide-react";
import { toast } from "@/lib/toast";
import { useQueryClient } from "@tanstack/react-query";

function EnhanceCredentialsForm() {
  const { data: credentials, isLoading } = useEnhanceAdminCredentials();
  const queryClient = useQueryClient();
  const [apiUrl, setApiUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (credentials?.apiUrl) {
      setApiUrl(credentials.apiUrl);
    }
  }, [credentials?.apiUrl]);

  const handleSave = async () => {
    const payload: { apiUrl?: string; apiKey?: string } = {};
    if (apiUrl.trim()) payload.apiUrl = apiUrl.trim();
    if (apiKey.trim()) payload.apiKey = apiKey.trim();
    if (!payload.apiUrl && !payload.apiKey) {
      toast.error("Enter a base URL or API key to save");
      return;
    }

    setSaving(true);
    try {
      await apiClient.put("/admin/enhance/credentials", payload);
      toast.short("Enhance credentials saved");
      setApiKey("");
      await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.credentials() });
      await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.status() });
    } catch (error: any) {
      toast.errorDescribed("Failed to save Enhance credentials", error?.message || "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="w-4 h-4" />
          API Credentials
        </CardTitle>
        <CardDescription>
          Admin-editable base URL and API key for the Enhance panel this reseller account talks to.
          Environment variables (<code>ENHANCE_API_URL</code> / <code>ENHANCE_API_KEY</code>) remain the
          fallback if nothing is saved here — no redeploy needed to change either value.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            Source:
            <Badge variant={credentials?.source === "database" ? "default" : "secondary"}>
              {credentials?.source === "database"
                ? "Admin-configured"
                : credentials?.source === "environment"
                  ? "Environment variables"
                  : "Not configured"}
            </Badge>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="enhance-api-url">Base URL</Label>
          <Input
            id="enhance-api-url"
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            placeholder="https://panel.example.com"
            disabled={saving || isLoading}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="enhance-api-key">
            API Key {credentials?.apiKeySet && <span className="text-muted-foreground font-normal">(configured — leave blank to keep)</span>}
          </Label>
          <Input
            id="enhance-api-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={credentials?.apiKeySet ? "•••••••••••••• (unchanged)" : "Enter API key"}
            disabled={saving || isLoading}
            autoComplete="off"
          />
        </div>
        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving || isLoading} size="sm">
            {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
            Save Credentials
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function EnhanceIntegrationCard() {
  const { data: status, isLoading, refetch } = useEnhanceAdminStatus();
  const { data: health } = useEnhanceAdminSubscriptionHealth();
  const [testing, setTesting] = useState(false);

  const handleTest = async () => {
    setTesting(true);
    try {
      const work = (async () => {
        const result = await apiClient.post("/admin/enhance/status/test", {});
        await refetch();
        if (!result.success) {
          throw new Error(result.message || "Health check failed");
        }
        return result;
      })();
      toast.promise(work, {
        loading: "Testing Enhance connection…",
        success: (result: any) => result.message || "Health check passed",
        error: (e: any) => e?.message || "Health check failed",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setTesting(false);
    }
  };

  if (isLoading) {
    return (
      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="py-12 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="w-5 h-5" />
            Enhance Web Hosting Integration
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-sm text-muted-foreground">Hard Gate</p>
              <Badge variant={status?.hardEnabled ? "default" : "secondary"}>
                {status?.hardEnabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Environment</p>
              <Badge variant={status?.envConfigured ? "default" : "secondary"}>
                {status?.envConfigured ? "Configured" : "Incomplete"}
              </Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">DB Credentials</p>
              <Badge variant={status?.dbConfigured ? "default" : "secondary"}>
                {status?.dbConfigured ? "Configured" : "Not set"}
              </Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Runtime Toggle</p>
              <Badge variant={status?.runtimeEnabled ? "default" : "secondary"}>
                {status?.runtimeEnabled ? "On" : "Off"}
              </Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Effective</p>
              <Badge variant={status?.effectiveEnabled ? "default" : "secondary"}>
                {status?.effectiveEnabled ? "Active" : "Inactive"}
              </Badge>
            </div>
          </div>

          {status?.missingEnv && status.missingEnv.length > 0 && !status.dbConfigured && (
            <div className="rounded-md bg-destructive/10 p-3">
              <p className="text-sm font-medium text-destructive flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Missing Environment Variables (or set them via the credentials form below)
              </p>
              <ul className="mt-1 text-sm text-destructive/80 list-disc list-inside">
                {status.missingEnv.map((env: string) => (
                  <li key={env}>{env}</li>
                ))}
              </ul>
            </div>
          )}

          {status?.lastHealthCheckAt && (
            <div className="text-sm text-muted-foreground">
              Last health check: {new Date(status.lastHealthCheckAt).toLocaleString()} —{" "}
              <span className={status.lastHealthStatus === "healthy" ? "text-green-600" : "text-red-600"}>
                {status.lastHealthStatus}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-2 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Runtime enable/disable is managed under{" "}
              <span className="font-medium text-foreground">Admin → Platform &amp; Audit → Feature toggles</span>.
            </p>
            <Button variant="outline" size="sm" onClick={handleTest} disabled={testing} className="shrink-0">
              {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1" />}
              Test Connection
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">Subscription health</CardTitle>
          <CardDescription>
            Error and missing-on-Enhance rows. Sync from Enhance or Mark canceled on the subscriptions list — neither action credits the wallet or deletes Enhance resources.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-sm text-muted-foreground">Error</p>
              <p className="text-lg font-semibold tabular-nums">{health?.error ?? "—"}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Missing on Enhance</p>
              <p className="text-lg font-semibold tabular-nums">{health?.missing_on_enhance ?? "—"}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Needs attention</p>
              <p className="text-lg font-semibold tabular-nums">{health?.needs_attention ?? "—"}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Canceled</p>
              <p className="text-lg font-semibold tabular-nums">{health?.cancelled ?? "—"}</p>
            </div>
          </div>
          {(health?.needs_attention ?? 0) > 0 ? (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Use Sync from Enhance or Mark canceled on the subscriptions list. Neither action credits the wallet or deletes Enhance resources.
            </p>
          ) : null}
          <Button variant="outline" size="sm" asChild>
            <Link to="/admin/hosting/subscriptions">Open subscriptions</Link>
          </Button>
        </CardContent>
      </Card>

      <EnhanceCredentialsForm />
    </div>
  );
}
