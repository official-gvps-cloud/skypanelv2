import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { platformKeys, usePlatformServerIpv6 } from "@/hooks/usePlatform";

export function PlatformDomainDnsHints({ server }: { server: any }) {
  const qc = useQueryClient();
  const serverId = server?.id as string | undefined;
  const { data, isLoading } = usePlatformServerIpv6(serverId);
  const [assigning, setAssigning] = useState(false);
  const ipv6 = data?.ipv6 || server?.ipv6 || null;
  const assignable = Boolean(data?.networking?.assignable) && !ipv6;

  const copy = (value: string) => {
    void navigator.clipboard.writeText(value);
    toast.success("Copied");
  };

  const assign = async () => {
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

  const ipv4 = server?.ipv4;
  const hostname = server?.rdns_hostname;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Point an A record to {ipv4 || "this server's IPv4"}
        {ipv6 ? `, an AAAA record to ${ipv6},` : ","} or a CNAME to {hostname || "the platform hostname"}.
        We do not write your DNS. HTTPS is automatic once DNS resolves here — Caddy issues and renews the certificate itself.
        IPv6-only DNS is enough: verify accepts AAAA, and the TLS check is a local SNI handshake on this server.
      </p>
      <div className="flex flex-wrap gap-2 text-xs font-mono">
        {ipv4 && (
          <Button size="sm" variant="outline" onClick={() => copy(ipv4)}>
            Copy IPv4
          </Button>
        )}
        {ipv6 && (
          <Button size="sm" variant="outline" onClick={() => copy(ipv6)}>
            Copy IPv6
          </Button>
        )}
        {hostname && (
          <Button size="sm" variant="outline" onClick={() => copy(hostname)}>
            Copy hostname
          </Button>
        )}
      </div>
      {!ipv6 && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-3 ring-1 ring-foreground/10 space-y-2 max-w-xl">
          <p className="text-sm">
            {isLoading
              ? "Checking this server's public IPv6…"
              : "No public IPv6 is assigned to this server yet. A SLAAC address is normally attached at create; you can request one if this instance has none."}
          </p>
          {assignable && (
            <Button size="sm" disabled={assigning} onClick={() => void assign()}>
              {assigning ? "Assigning IPv6…" : "Assign IPv6"}
            </Button>
          )}
        </div>
      )}
      {ipv6 && data?.networking?.slaac?.prefix != null && (
        <p className="text-xs text-muted-foreground font-mono">
          SLAAC {ipv6}/{data.networking.slaac.prefix}
          {data.networking.slaac.rdns ? ` · PTR ${data.networking.slaac.rdns}` : ""}
          {data.networking.ranges.length > 0
            ? ` · ranges ${data.networking.ranges.map((r) => `${r.range}/${r.prefix}`).join(", ")}`
            : ""}
        </p>
      )}
    </div>
  );
}
