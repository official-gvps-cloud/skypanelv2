/**
 * Breadcrumb utility for generating breadcrumbs from the current route
 */

import { getAdminBreadcrumbTrail } from "./adminNavigation";
import { APP_DETAIL_TABS } from "./platformTabs";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  isActive?: boolean;
}

export interface DynamicBreadcrumbOverride {
  path: string;
  label: string;
}

// Segments that should be skipped when followed by an ID (they act as path prefixes, not routes)
const SKIP_SEGMENTS_BEFORE_ID = ["invoice", "transaction", "user"];

const ID_SEGMENT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;

const APP_DETAIL_TAB_IDS = new Set(APP_DETAIL_TABS.map((tab) => tab.id));

const routeLabels: Record<string, string> = {
  "/": "Home",
  "/dashboard": "Dashboard",
  "/vps": "VPS",
  "/vps/:id": "VPS Details",
  "/firewalls": "Firewalls",
  "/firewalls/:id": "Firewall",
  "/volumes": "Volumes",
  "/reserved-ips": "Reserved IPs",
  "/ssh-keys": "SSH Keys",
  "/containers": "Containers",
  "/containers/:id": "Container Details",
  "/billing": "Billing",
  "/billing/invoice": "Invoices",
  "/billing/invoice/:id": "Invoice Details",
  "/billing/transaction": "Transactions",
  "/billing/transaction/:id": "Transaction",
  "/billing/payment/success": "Payment Success",
  "/billing/payment/cancel": "Payment Cancelled",
  "/support": "Support",
  "/settings": "Settings",
  "/activity": "Activity",
  "/notes": "Notes",
  "/app-platform": "App Platform",
  "/app-platform/new": "New App Server",
  "/app-platform/store": "App Platform Store",
  "/app-platform/github/callback": "GitHub App",
  "/app-platform/:id": "App Server",
  "/app-platform/:id/apps/:id": "App",
  "/organizations": "Organizations",
  "/organizations/:id": "Organization Details",
  "/api-docs": "API Docs",
  "/admin": "Admin",
};

function isIdSegment(segment: string): boolean {
  return ID_SEGMENT.test(segment);
}

/** `/app-platform/:id/apps/:appId/overview` → `/app-platform/:id/apps/:id`. */
function toRoutePattern(path: string): string {
  return path
    .split("/")
    .map((segment) => (segment && isIdSegment(segment) ? ":id" : segment))
    .join("/");
}

function isAppDetailTabSegment(segments: string[], index: number): boolean {
  return (
    index === segments.length - 1 &&
    segments.length >= 5 &&
    segments[0] === "app-platform" &&
    segments[2] === "apps" &&
    APP_DETAIL_TAB_IDS.has(segments[index])
  );
}

export function generateBreadcrumbs(
  pathname: string,
  dynamicOverrides?: DynamicBreadcrumbOverride[]
): BreadcrumbItem[] {
  // Start with dashboard as home
  const breadcrumbs: BreadcrumbItem[] = [
    { label: "Dashboard", href: "/dashboard" },
  ];

  // Skip if on dashboard
  if (pathname === "/dashboard" || pathname === "/") {
    return [{ label: "Dashboard", isActive: true }];
  }

  // Admin nested routes: Admin → Group → Section (→ User)
  const adminPath = pathname.replace(/\/+$/, "") || "/";
  if (adminPath === "/admin" || adminPath.startsWith("/admin/")) {
    const crumbs: BreadcrumbItem[] = [{ label: "Admin", href: "/admin" }];
    const trail = getAdminBreadcrumbTrail(adminPath);
    for (let i = 0; i < trail.length; i++) {
      const item = trail[i];
      const isLast = i === trail.length - 1;
      crumbs.push({
        label: item.label,
        href: isLast ? undefined : item.href,
        isActive: isLast,
      });
    }
    if (trail.length === 0) {
      crumbs[0].isActive = true;
      delete crumbs[0].href;
    } else {
      // Apply dynamic overrides (e.g. user name) on the leaf
      const leaf = crumbs[crumbs.length - 1];
      const override = dynamicOverrides?.find(
        (o) => o.path === adminPath || adminPath.startsWith(`${o.path}/`),
      );
      if (override?.label) {
        leaf.label = override.label;
      }
    }
    return crumbs;
  }

  // Parse pathname segments
  const segments = pathname.split("/").filter(Boolean);

  // Build breadcrumbs from segments
  let currentPath = "";
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const nextSegment = segments[i + 1];
    const isNextSegmentId = Boolean(nextSegment && isIdSegment(nextSegment));

    // Skip segments that act as path prefixes (e.g., 'invoice' in /billing/invoice/:id)
    // when they are followed by an ID, since they don't represent a real page
    if (SKIP_SEGMENTS_BEFORE_ID.includes(segment) && isNextSegmentId) {
      currentPath += `/${segment}`;
      continue;
    }

    // App tabs are in-page navigation. Keep "Apps" (the collection) but drop
    // the trailing overview/settings/… crumb so the app name is the leaf.
    if (isAppDetailTabSegment(segments, i)) {
      continue;
    }

    currentPath += `/${segment}`;

    const dynamicOverride = dynamicOverrides?.find((override) => override.path === currentPath);

    if (dynamicOverride) {
      breadcrumbs.push({
        label: dynamicOverride.label,
        href: currentPath,
      });
    } else if (isIdSegment(segment)) {
      // Never reuse the parent list label (that doubled "App Platform").
      const label = routeLabels[toRoutePattern(currentPath)] || segment;
      breadcrumbs.push({
        label,
        href: currentPath,
      });
    } else {
      const label = routeLabels[currentPath] || routeLabels[toRoutePattern(currentPath)] || capitalize(segment);
      breadcrumbs.push({
        label,
        href: currentPath,
      });
    }
  }

  if (breadcrumbs.length > 0) {
    breadcrumbs[breadcrumbs.length - 1].isActive = true;
  }

  return breadcrumbs;
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
