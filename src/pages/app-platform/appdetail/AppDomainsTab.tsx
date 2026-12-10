import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlatformDomainDnsHints } from "@/components/AppServers/PlatformDomainDnsHints";
import { platformKeys, usePlatformDomains } from "@/hooks/usePlatform";

export default function AppDomainsTab({ app, server }: { app: any; server: any }) {
  const qc = useQueryClient();
  const { data } = usePlatformDomains(app.id);
  const [hostname, setHostname] = useState("");
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const [basicAuthUser, setBasicAuthUser] = useState("");
  const [basicAuthPassword, setBasicAuthPassword] = useState("");
  const [wwwRedirect, setWwwRedirect] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: platformKeys.domains(app.id) });

  const add = async () => {
    try {
      await apiClient.post(`/platform/apps/${app.id}/domains`, { hostname });
      toast.success("Domain added — point DNS then verify");
      setHostname("");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to add domain");
    }
  };

  const openOptions = (d: any) => {
    setOptionsFor(d.id);
    setBasicAuthUser(d.basic_auth_user || "");
    setBasicAuthPassword("");
    setWwwRedirect(Boolean(d.www_redirect));
  };

  const saveOptions = async (domainId: string) => {
    try {
      await apiClient.patch(`/platform/domains/${domainId}/options`, {
        basicAuthUser: basicAuthUser.trim() || null,
        basicAuthPassword: basicAuthPassword || undefined,
        wwwRedirect,
      });
      toast.success("Domain options saved");
      setOptionsFor(null);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save domain options");
    }
  };

  return (
    <div className="space-y-4">
      <PlatformDomainDnsHints server={server} />
      <div className="flex gap-2 max-w-md">
        <Input placeholder="app.example.com" value={hostname} onChange={(e) => setHostname(e.target.value)} />
        <Button onClick={() => void add()}>Add custom domain</Button>
      </div>
      <div className="divide-y ring-1 ring-foreground/10">
        {(data?.domains ?? []).map((d: any) => (
          <div key={d.id} className="px-4 py-3 text-sm space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-mono">{d.hostname}</div>
                <div className="text-xs text-muted-foreground">
                  {d.kind} · dns {d.dns_status} · ssl {d.ssl_status}{d.is_primary ? " · primary" : ""}
                  {d.basic_auth_enabled ? " · password protected" : ""}{d.www_redirect ? " · www redirect" : ""}
                </div>
                {d.ssl_status === "error" && (
                  <div className="text-xs text-destructive">Caddy could not obtain a certificate — check that DNS resolves to this server's IPv4 or IPv6.</div>
                )}
              </div>
              <div className="flex gap-2">
                {d.kind === "custom" && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void apiClient.post(`/platform/domains/${d.id}/verify`, {}).then(invalidate).catch((e: any) => toast.error(e?.message || "Verify failed"))}>Verify</Button>
                    <Button size="sm" variant="outline" onClick={() => void apiClient.delete(`/platform/domains/${d.id}`).then(() => toast.success("Domain removed")).then(invalidate).catch((e: any) => toast.error(e?.message || "Failed to remove domain"))}>Remove</Button>
                  </>
                )}
                <Button size="sm" variant="outline" disabled={d.is_primary || (d.kind === "custom" && d.dns_status !== "verified")} onClick={() => void apiClient.post(`/platform/domains/${d.id}/primary`, {}).then(() => toast.success("Primary domain updated")).then(invalidate).catch((e: any) => toast.error(e?.message || "Failed to set primary domain"))}>Primary</Button>
                <Button size="sm" variant="outline" onClick={() => openOptions(d)}>Options</Button>
              </div>
            </div>
            {optionsFor === d.id && (
              <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-3 ring-1 ring-foreground/10 space-y-2 max-w-md">
                <Label>Basic auth username (blank to disable)</Label>
                <Input value={basicAuthUser} onChange={(e) => setBasicAuthUser(e.target.value)} />
                <Label>Basic auth password</Label>
                <Input type="password" placeholder={d.basic_auth_hash ? "leave blank to keep current password" : ""} value={basicAuthPassword} onChange={(e) => setBasicAuthPassword(e.target.value)} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={wwwRedirect} onChange={(e) => setWwwRedirect(e.target.checked)} />
                  Also serve {d.hostname.startsWith("www.") ? d.hostname.slice(4) : `www.${d.hostname}`}, redirecting to {d.hostname}
                </label>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void saveOptions(d.id)}>Save</Button>
                  <Button size="sm" variant="outline" onClick={() => setOptionsFor(null)}>Cancel</Button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
