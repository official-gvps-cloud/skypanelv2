/**
 * Route → AppLayout TerminalPanel title.
 * Longest-prefix match so detail routes don't inherit the list title.
 */

import type { DynamicBreadcrumbOverride } from "@/lib/breadcrumbs";
import { generateBreadcrumbs } from "@/lib/breadcrumbs";
import { getAdminSectionTitle } from "@/lib/adminNavigation";

/** Exact and prefix patterns, longest first after sort at lookup time. */
const WORKSPACE_TITLES: Array<{ prefix: string; title: string; exact?: boolean }> = [
  { prefix: "/dashboard", title: "Dashboard", exact: true },
  { prefix: "/vps", title: "VPS Instances", exact: true },
  { prefix: "/vps/", title: "VPS Details" },
  { prefix: "/hosting/store", title: "Hosting Store" },
  { prefix: "/hosting/", title: "Hosting Details" },
  { prefix: "/hosting", title: "Web Hosting", exact: true },
  { prefix: "/app-platform/store", title: "App Platform Store" },
  { prefix: "/app-platform/github/callback", title: "GitHub App" },
  { prefix: "/app-platform/new", title: "New App Server" },
  { prefix: "/app-platform/", title: "App Server" },
  { prefix: "/app-platform", title: "App Platform", exact: true },
  { prefix: "/volumes", title: "Volumes", exact: true },
  { prefix: "/firewalls/", title: "Firewall" },
  { prefix: "/firewalls", title: "Firewalls", exact: true },
  { prefix: "/reserved-ips", title: "Reserved IPs", exact: true },
  { prefix: "/ssh-keys", title: "SSH Keys", exact: true },
  { prefix: "/notes", title: "Notes", exact: true },
  { prefix: "/organizations/", title: "Organization" },
  { prefix: "/organizations", title: "Organizations", exact: true },
  { prefix: "/billing/payment/success", title: "Payment Success" },
  { prefix: "/billing/payment/cancel", title: "Payment Cancelled" },
  { prefix: "/billing/invoice/", title: "Invoice Details" },
  { prefix: "/billing/transaction/", title: "Transaction Details" },
  { prefix: "/billing", title: "Billing & Payments", exact: true },
  { prefix: "/support", title: "Support Tickets" },
  { prefix: "/settings", title: "Settings", exact: true },
  { prefix: "/activity", title: "Activity Log", exact: true },
];

/**
 * Resolve the TerminalPanel workspace title for the current pathname.
 * Prefer dynamic breadcrumb overrides (e.g. VPS instance name) when present.
 */
export function getWorkspaceTitle(
  pathname: string,
  dynamicOverrides?: DynamicBreadcrumbOverride[],
): string {
  const path = pathname.replace(/\/+$/, "") || "/";

  if (dynamicOverrides?.length) {
    const exactOverride = dynamicOverrides.find((o) => o.path === path || o.path === pathname);
    if (exactOverride?.label) {
      return exactOverride.label;
    }
    // App Platform tabs live under the resource path we override (server or app).
    if (path.startsWith("/app-platform/")) {
      const matching = dynamicOverrides
        .filter((o) => o.label && path.startsWith(`${o.path}/`))
        .sort((a, b) => b.path.length - a.path.length);
      if (matching[0]?.label) {
        return matching[0].label;
      }
    }
  }

  if (path === "/admin" || path.startsWith("/admin/")) {
    const adminTitle = getAdminSectionTitle(path);
    if (adminTitle) return adminTitle;
  }

  const sorted = [...WORKSPACE_TITLES].sort(
    (a, b) => b.prefix.length - a.prefix.length,
  );

  for (const entry of sorted) {
    if (entry.exact) {
      if (path === entry.prefix) return entry.title;
      continue;
    }
    if (path === entry.prefix || path.startsWith(entry.prefix.endsWith("/") ? entry.prefix : `${entry.prefix}/`)) {
      return entry.title;
    }
  }

  const crumbs = generateBreadcrumbs(pathname, dynamicOverrides);
  const active = [...crumbs].reverse().find((c) => c.isActive) ?? crumbs[crumbs.length - 1];
  return active?.label ?? "Workspace";
}
