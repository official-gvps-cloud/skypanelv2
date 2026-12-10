/** Compose services a customer can open a terminal into (web first). */
export function appTerminalServices(app: {
  web_service?: string | null;
  extra_ports?: Array<{ service?: string }> | null;
}): string[] {
  const names = new Set<string>();
  if (app.web_service) names.add(String(app.web_service));
  for (const port of app.extra_ports || []) {
    if (port?.service) names.add(String(port.service));
  }
  return [...names];
}

/** Live preview of the platform hostname the slug will mint. */
export function previewAppPlatformHostname(slug: string | undefined, rdnsHostname: string | undefined): string {
  const safeSlug = String(slug || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "your-app";
  const host = String(rdnsHostname || "").trim().replace(/^\.+|\.+$/g, "");
  return host ? `${safeSlug}.${host}` : safeSlug;
}

/** Visible (non-generated) schema defaults for store install forms. */
export function visibleEnvDefaults(schema: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(schema)) return out;
  for (const field of schema as Array<{ name?: string; generate?: string; derive?: string; default?: string }>) {
    const name = field?.name;
    if (!name || field.generate || field.derive || field.default == null || String(field.default) === "") continue;
    out[name] = String(field.default);
  }
  return out;
}
