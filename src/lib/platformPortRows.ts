export type PortRowValue = {
  service: string;
  target: string;
  published: string;
  protocol: "tcp" | "udp";
};

export const emptyPortRow = (): PortRowValue => ({
  service: "app",
  target: "80",
  published: "",
  protocol: "tcp",
});

export function portRowsFromStored(ports: unknown): PortRowValue[] {
  if (!Array.isArray(ports) || ports.length === 0) return [];
  return ports.map((p: any) => ({
    service: String(p?.service ?? ""),
    target: p?.target == null ? "" : String(p.target),
    published: p?.published == null || p.published === "" ? "" : String(p.published),
    protocol: p?.protocol === "udp" ? "udp" : "tcp",
  }));
}

/** Convert rows to the API shape; incomplete rows (no service or target) are dropped. */
export function portRowsToPayload(rows: PortRowValue[]) {
  return rows
    .filter((r) => r.service.trim() && r.target.trim())
    .map((r) => ({
      service: r.service.trim(),
      target: Number(r.target),
      ...(r.published.trim() ? { published: Number(r.published) } : {}),
      protocol: r.protocol,
    }));
}
