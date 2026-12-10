import type { FirewallRuleset, OrgFirewall } from "@/hooks/useFirewalls";

/**
 * Expand a firewall rule port spec ("22", "22,80,443", "8000-8003") into
 * individual port numbers, ignoring invalid tokens. Mirrors the backend
 * parsePortSpec in api/services/customerFirewallService.ts.
 */
export function parsePortSpec(ports: string | undefined | null): number[] {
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

/** Ports opened by inbound ACCEPT rules (matches the list table's Open ports column). */
export function collectInboundAcceptPorts(rules?: FirewallRuleset): number[] {
  const ports = new Set<number>();
  for (const rule of rules?.inbound ?? []) {
    if (String(rule.action || "").toUpperCase() !== "ACCEPT") continue;
    for (const port of parsePortSpec(rule.ports)) ports.add(port);
  }
  return [...ports].sort((a, b) => a - b);
}

export function firewallHasAnyInboundPort(fw: OrgFirewall, ports: number[]): boolean {
  const open = collectInboundAcceptPorts(fw.rules);
  return ports.some((p) => open.includes(p));
}
