import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Shield } from "lucide-react";

type FirewallRule = {
  protocol?: string;
  ports?: string;
  action?: string;
  label?: string;
  addresses?: { ipv4?: string[]; ipv6?: string[] };
};

type Firewall = {
  id: number;
  label?: string;
  status?: string;
  rules?: {
    inbound_policy?: string;
    outbound_policy?: string;
    inbound?: FirewallRule[];
    outbound?: FirewallRule[];
  };
};

type ServicePreset = "custom" | "ssh" | "http" | "https";

const RULE_LABEL_RE = /^[a-zA-Z]((?![_-]{2})[a-zA-Z0-9-_])+$/;

const SERVICE_PRESETS: Record<Exclude<ServicePreset, "custom">, {
  protocol: string;
  ports: string;
  action: "ACCEPT";
  label: string;
}> = {
  ssh: { protocol: "TCP", ports: "22", action: "ACCEPT", label: "ssh" },
  http: { protocol: "TCP", ports: "80", action: "ACCEPT", label: "http" },
  https: { protocol: "TCP", ports: "443", action: "ACCEPT", label: "https" },
};

const DEFAULT_INBOUND_PRESETS = [
  { protocol: "TCP", ports: "22", action: "ACCEPT" as const, label: "ssh", addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] } },
  { protocol: "TCP", ports: "80", action: "ACCEPT" as const, label: "http", addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] } },
  { protocol: "TCP", ports: "443", action: "ACCEPT" as const, label: "https", addresses: { ipv4: ["0.0.0.0/0"], ipv6: ["::/0"] } },
];

function parsePortSpec(ports: string | undefined | null): number[] {
  const out: number[] = [];
  const raw = String(ports || "").trim();
  if (!raw) return out;
  for (const part of raw.split(",")) {
    const token = part.trim();
    if (!token) continue;
    const range = token.split("-");
    if (range.length === 2) {
      const start = Number(range[0]);
      const end = Number(range[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > 65535 || start > end) {
        continue;
      }
      for (let p = start; p <= end; p += 1) out.push(p);
      continue;
    }
    const n = Number(token);
    if (Number.isInteger(n) && n >= 1 && n <= 65535) out.push(n);
  }
  return out;
}

function ruleCoversTcpPort(rule: FirewallRule, port: number): boolean {
  if (String(rule.action || "").toUpperCase() !== "ACCEPT") return false;
  if (String(rule.protocol || "").toUpperCase() !== "TCP") return false;
  return parsePortSpec(rule.ports).includes(port);
}

function splitAddrList(value: string): string[] {
  return value.split(/[,\s]+/).map((token) => token.trim()).filter(Boolean);
}

function labelError(value: string): string | null {
  const label = value.trim();
  if (!label) return null;
  if (label.length < 3 || label.length > 32) return "Label must be 3–32 characters";
  if (!RULE_LABEL_RE.test(label)) {
    return "Label must start with a letter and use only letters, numbers, hyphens, or underscores";
  }
  return null;
}

function sensitiveInboundPorts(rule: FirewallRule): number[] {
  if (String(rule.action || "ACCEPT").toUpperCase() !== "ACCEPT") return [];
  if (String(rule.protocol || "TCP").toUpperCase() !== "TCP") return [];
  return parsePortSpec(rule.ports).filter((port) => port === 22 || port === 80 || port === 443);
}

function removeWarning(ports: number[], kind: "vps" | "platform"): string {
  const bits: string[] = [];
  if (ports.includes(22)) {
    bits.push(kind === "platform"
      ? "Closing 22 blocks SSH and the App Platform agent from the internet."
      : "Closing 22 blocks SSH from the internet.");
  }
  if (ports.includes(80)) {
    bits.push(kind === "platform"
      ? "Closing 80 blocks HTTP and Let's Encrypt HTTP-01."
      : "Closing 80 blocks HTTP from the internet.");
  }
  if (ports.includes(443)) {
    bits.push(kind === "platform"
      ? "Closing 443 blocks Caddy HTTPS for apps and custom domains."
      : "Closing 443 blocks HTTPS from the internet.");
  }
  return bits.join(" ");
}

export function ServerFirewallPanel({
  kind,
  serverId,
}: {
  kind: "vps" | "platform";
  serverId: string;
}) {
  const qc = useQueryClient();
  const base = kind === "platform" ? `/platform/servers/${serverId}/firewalls` : `/vps/${serverId}/firewalls`;
  const { data, isLoading } = useQuery({
    queryKey: ["firewalls", kind, serverId],
    queryFn: async () => await apiClient.get(base) as { firewalls: Firewall[] },
    enabled: Boolean(serverId),
  });
  const firewalls = data?.firewalls ?? [];
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<ServicePreset>("custom");
  const [direction, setDirection] = useState<"inbound" | "outbound">("inbound");
  const [protocol, setProtocol] = useState("TCP");
  const [ports, setPorts] = useState("");
  const [action, setAction] = useState<"ACCEPT" | "DROP">("ACCEPT");
  const [label, setLabel] = useState("");
  const [ipv4, setIpv4] = useState("");
  const [ipv6, setIpv6] = useState("");
  const [pendingRemove, setPendingRemove] = useState<{
    direction: "inbound" | "outbound";
    index: number;
    ports: number[];
  } | null>(null);

  const primary = firewalls[0];
  const inbound = primary?.rules?.inbound ?? [];
  const outbound = primary?.rules?.outbound ?? [];
  const missingDefaults = DEFAULT_INBOUND_PRESETS.filter((presetRule) =>
    !inbound.some((rule) => ruleCoversTcpPort(rule, Number(presetRule.ports))),
  );

  // App Platform must keep inbound TCP 22 reachable: the agent watchdog's
  // rescue path SSHes in on 22. The API rejects removing the last rule
  // covering it, so mirror that here and disable Remove up front instead of
  // failing after the confirm dialog. Duplicate 22 rules stay removable.
  const isSshLocked = (rule: FirewallRule) =>
    kind === "platform"
    && ruleCoversTcpPort(rule, 22)
    && inbound.filter((r) => ruleCoversTcpPort(r, 22)).length === 1;

  const invalidate = () => qc.invalidateQueries({ queryKey: ["firewalls", kind, serverId] });

  const applyPreset = (next: ServicePreset) => {
    setPreset(next);
    if (next === "custom") return;
    const spec = SERVICE_PRESETS[next];
    setDirection("inbound");
    setProtocol(spec.protocol);
    setPorts(spec.ports);
    setAction(spec.action);
    setLabel(spec.label);
  };

  const markCustomIfNeeded = () => {
    if (preset !== "custom") setPreset("custom");
  };

  const create = async () => {
    setBusy(true);
    try {
      await apiClient.post(base, {});
      toast.success("Firewall created with SSH/80/443 open");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to create firewall");
    } finally {
      setBusy(false);
    }
  };

  const postRule = async (body: Record<string, unknown>) => {
    if (!primary) return;
    await apiClient.post(`${base}/${primary.id}/rules`, body);
  };

  const addRule = async () => {
    if (!primary || !ports.trim()) {
      toast.error("Enter a port (for example 22 or 8080)");
      return;
    }
    const err = labelError(label);
    if (err) {
      toast.error(err);
      return;
    }
    setBusy(true);
    try {
      await postRule({
        direction,
        protocol,
        ports: ports.trim(),
        action,
        label: label.trim() || undefined,
        addresses: {
          ipv4: splitAddrList(ipv4),
          ipv6: splitAddrList(ipv6),
        },
      });
      toast.success("Rule added");
      setPorts("");
      setLabel("");
      setIpv4("");
      setIpv6("");
      setPreset("custom");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to add rule");
    } finally {
      setBusy(false);
    }
  };

  const restoreDefaults = async () => {
    if (!primary || missingDefaults.length === 0) return;
    setBusy(true);
    try {
      for (const rule of missingDefaults) {
        await postRule({
          direction: "inbound",
          protocol: rule.protocol,
          ports: rule.ports,
          action: rule.action,
          label: rule.label,
          addresses: rule.addresses,
        });
      }
      toast.success("Restored missing SSH/HTTP/HTTPS rules");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to restore default rules");
      await invalidate();
    } finally {
      setBusy(false);
    }
  };

  const removeRule = async (dir: "inbound" | "outbound", index: number) => {
    if (!primary) return;
    setBusy(true);
    try {
      await apiClient.delete(`${base}/${primary.id}/rules/${index}?direction=${dir}`);
      toast.success("Rule removed");
      setPendingRemove(null);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to remove rule");
    } finally {
      setBusy(false);
    }
  };

  const requestRemove = (dir: "inbound" | "outbound", index: number, rule: FirewallRule) => {
    const portsToWarn = dir === "inbound" ? sensitiveInboundPorts(rule) : [];
    if (portsToWarn.length > 0) {
      setPendingRemove({ direction: dir, index, ports: portsToWarn });
      return;
    }
    void removeRule(dir, index);
  };

  const summarize = (rule: FirewallRule) => {
    const addrs = [...(rule.addresses?.ipv4 || []), ...(rule.addresses?.ipv6 || [])].join(", ") || "any";
    return `${rule.action || "ACCEPT"} ${rule.protocol || "TCP"} ${rule.ports || "—"} · ${addrs}`;
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading firewall…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <Shield className="mt-0.5 h-4 w-4 text-primary" />
        <div>
          <h3 className="text-sm font-medium">Cloud firewall</h3>
          <p className="text-xs text-muted-foreground">
            Cloud firewall attached to this server. New firewalls start with inbound SSH, HTTP, and HTTPS open to the world.
            You can remove those rules and add them back, or restrict them to specific IPs.
            {kind === "platform"
              ? " On App Platform, port 22 must stay open for the agent's rescue path and cannot be removed; closing 80 or 443 blocks Let's Encrypt or Caddy HTTPS from the internet."
              : ""}
          </p>
        </div>
      </div>

      {!primary ? (
        <Button disabled={busy} onClick={() => void create()}>
          {busy ? "Creating…" : "Create firewall"}
        </Button>
      ) : (
        <>
          <p className="text-xs text-muted-foreground font-mono">
            {primary.label || `Firewall ${primary.id}`} · {primary.status || "unknown"} · inbound {primary.rules?.inbound_policy || "DROP"} / outbound {primary.rules?.outbound_policy || "ACCEPT"}
          </p>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs uppercase tracking-wide text-muted-foreground">Inbound</h4>
              {missingDefaults.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void restoreDefaults()}
                >
                  Restore {missingDefaults.map((rule) => rule.label.toUpperCase()).join(" / ")}
                </Button>
              )}
            </div>
            {inbound.length === 0 && <p className="text-sm text-muted-foreground">No inbound rules.</p>}
            <TooltipProvider>
              {inbound.map((rule, idx) => {
                const sshLocked = isSshLocked(rule);
                return (
                  <div key={`in-${idx}`} className="flex items-center justify-between gap-2 border border-border px-3 py-2 text-sm">
                    <span>{rule.label ? `${rule.label}: ` : ""}{summarize(rule)}</span>
                    {sshLocked ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span>
                            <Button type="button" variant="outline" size="sm" disabled>
                              Remove
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>Inbound TCP 22 must stay open: the App Platform agent's rescue path SSHes in on port 22 to restart a silent agent.</p>
                        </TooltipContent>
                      </Tooltip>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => requestRemove("inbound", idx, rule)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                );
              })}
            </TooltipProvider>
          </div>
          <div className="space-y-2">
            <h4 className="text-xs uppercase tracking-wide text-muted-foreground">Outbound</h4>
            {outbound.length === 0 && <p className="text-sm text-muted-foreground">No outbound rules (policy {primary.rules?.outbound_policy || "ACCEPT"}).</p>}
            {outbound.map((rule, idx) => (
              <div key={`out-${idx}`} className="flex items-center justify-between gap-2 border border-border px-3 py-2 text-sm">
                <span>{rule.label ? `${rule.label}: ` : ""}{summarize(rule)}</span>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => requestRemove("outbound", idx, rule)}>
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <Label>Service</Label>
              <select
                className="w-full border bg-background px-3 py-2"
                value={preset}
                onChange={(e) => applyPreset(e.target.value as ServicePreset)}
              >
                <option value="custom">Custom</option>
                <option value="ssh">SSH (TCP 22)</option>
                <option value="http">HTTP (TCP 80)</option>
                <option value="https">HTTPS (TCP 443)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Direction</Label>
              <select className="w-full border bg-background px-3 py-2" value={direction} onChange={(e) => { markCustomIfNeeded(); setDirection(e.target.value as "inbound" | "outbound"); }}>
                <option value="inbound">inbound</option>
                <option value="outbound">outbound</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Protocol</Label>
              <select className="w-full border bg-background px-3 py-2" value={protocol} onChange={(e) => { markCustomIfNeeded(); setProtocol(e.target.value); }}>
                <option value="TCP">TCP</option>
                <option value="UDP">UDP</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Ports</Label>
              <Input value={ports} onChange={(e) => { markCustomIfNeeded(); setPorts(e.target.value); }} placeholder="8080" />
            </div>
            <div className="space-y-1">
              <Label>Action</Label>
              <select className="w-full border bg-background px-3 py-2" value={action} onChange={(e) => { markCustomIfNeeded(); setAction(e.target.value as "ACCEPT" | "DROP"); }}>
                <option value="ACCEPT">ACCEPT</option>
                <option value="DROP">DROP</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Label</Label>
              <Input value={label} onChange={(e) => { markCustomIfNeeded(); setLabel(e.target.value); }} placeholder="optional" />
              <p className="text-[11px] text-muted-foreground">3–32 characters, start with a letter. Letters, numbers, hyphens, underscores.</p>
            </div>
            <div className="space-y-1">
              <Label>IPv4 sources</Label>
              <Input value={ipv4} onChange={(e) => setIpv4(e.target.value)} placeholder="0.0.0.0/0" />
            </div>
            <div className="space-y-1">
              <Label>IPv6 sources</Label>
              <Input value={ipv6} onChange={(e) => setIpv6(e.target.value)} placeholder="::/0" />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Leave both IP fields blank for any source. Fill only IPv4 to allow that family and block IPv6 (and the other way around). Comma-separated CIDRs or single IPs.
          </p>
          <Button disabled={busy} onClick={() => void addRule()}>
            {busy ? "Saving…" : "Add rule"}
          </Button>
        </>
      )}

      <AlertDialog open={pendingRemove !== null} onOpenChange={(open) => { if (!open) setPendingRemove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove firewall rule?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingRemove ? removeWarning(pendingRemove.ports, kind) : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                if (pendingRemove) void removeRule(pendingRemove.direction, pendingRemove.index);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
