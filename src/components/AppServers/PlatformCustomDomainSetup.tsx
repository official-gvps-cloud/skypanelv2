import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { platformKeys, usePlatformServerIpv6 } from "@/hooks/usePlatform";

function copyValue(value: string) {
  void navigator.clipboard.writeText(value);
  toast.success("Copied");
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground w-20 shrink-0">{label}</span>
      <code className="font-mono text-xs break-all min-w-0 flex-1">{value}</code>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0"
        onClick={() => copyValue(value)}
      >
        <Copy className="h-3 w-3 mr-1.5" />
        Copy
      </Button>
    </div>
  );
}

/**
 * Customer-facing custom-domain helper for the server Domains tab.
 * CNAME-first; A/AAAA collapsed; quiet IPv6 assign. Not used by the per-app
 * Domains tab (that still uses PlatformDomainDnsHints).
 */
export function PlatformCustomDomainSetup({
  server,
  waitingHostnames,
  focusHostname,
}: {
  server: any;
  waitingHostnames: string[];
  focusHostname?: string | null;
}) {
  const qc = useQueryClient();
  const serverId = server?.id as string | undefined;
  const { data, isLoading } = usePlatformServerIpv6(serverId);
  const [assigning, setAssigning] = useState(false);
  const ipv6 = data?.ipv6 || server?.ipv6 || null;
  const assignable = Boolean(data?.networking?.assignable) && !ipv6;
  const ipv4 = server?.ipv4 as string | undefined;
  const target = (server?.rdns_hostname as string | undefined) || "";

  const assignIpv6 = async () => {
    if (!serverId) return;
    setAssigning(true);
    try {
      await apiClient.post(`/platform/servers/${serverId}/ipv6/assign`, {});
      toast.success("IPv6 assigned");
      await Promise.all([
        qc.invalidateQueries({ queryKey: platformKeys.ipv6(serverId) }),
        qc.invalidateQueries({ queryKey: platformKeys.server(serverId) }),
        qc.invalidateQueries({ queryKey: platformKeys.servers() }),
      ]);
    } catch (error: any) {
      toast.error(error?.message || "Could not assign IPv6");
    } finally {
      setAssigning(false);
    }
  };

  const ordered = focusHostname && waitingHostnames.includes(focusHostname)
    ? [focusHostname, ...waitingHostnames.filter((h) => h !== focusHostname)]
    : waitingHostnames;
  const showSetup = ordered.length > 0 && Boolean(target);

  return (
    <div id="platform-custom-domain-setup" className="space-y-3">
      {showSetup && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
          <p className="text-sm font-medium">At your domain registrar, create a CNAME</p>
          <div className="space-y-3">
            {ordered.map((hostname) => (
              <div
                key={hostname}
                className={hostname === focusHostname ? "space-y-1.5 rounded-lg ring-1 ring-primary/40 p-2" : "space-y-1.5"}
              >
                <CopyRow label="Host" value={hostname} />
                <CopyRow label="Points to" value={target} />
              </div>
            ))}
          </div>
          <Collapsible>
            <CollapsibleTrigger className="text-xs text-primary underline-offset-4 hover:underline">
              Use an A record instead
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-1.5">
              {ipv4 && <CopyRow label="IPv4" value={ipv4} />}
              {ipv6 && <CopyRow label="IPv6" value={ipv6} />}
              {!ipv4 && !ipv6 && (
                <p className="text-xs text-muted-foreground">No public address is available yet.</p>
              )}
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
      {!isLoading && !ipv6 && (
        <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-2">
          Optional: this server has no IPv6 yet.
          {assignable && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7"
              disabled={assigning}
              onClick={() => void assignIpv6()}
            >
              {assigning ? "Assigning…" : "Assign IPv6"}
            </Button>
          )}
        </p>
      )}
    </div>
  );
}
