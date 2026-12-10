/**
 * Maps legacy `/admin#hash` (and aliases) to the nested `/admin/...` path tree.
 * Used by AdminLegacyRedirect so old bookmarks keep working.
 */

export interface AdminLegacyRedirect {
  pathname: string;
  search?: string;
}

/** Old hash section id (without #) → new path (+ optional query). */
export const ADMIN_HASH_REDIRECTS: Record<string, AdminLegacyRedirect> = {
  support: { pathname: "/admin/support" },
  "contact-management": { pathname: "/admin/support/contact" },
  platform: { pathname: "/admin/support/contact" },
  "user-management": { pathname: "/admin/customers/users" },
  organizations: { pathname: "/admin/customers/organizations" },
  "ssh-keys": { pathname: "/admin/customers/ssh-keys" },
  servers: { pathname: "/admin/compute/servers" },
  networking: { pathname: "/admin/compute/networking" },
  stackscripts: { pathname: "/admin/compute/stackscripts" },
  regions: { pathname: "/admin/compute/regions" },
  "region-labels": { pathname: "/admin/compute/regions", search: "?tab=labels" },
  "category-mappings": { pathname: "/admin/catalog/category-mappings" },
  providers: { pathname: "/admin/compute/providers" },
  "linode-account": { pathname: "/admin/compute/linode-account" },
  "app-platform": { pathname: "/admin/compute/app-platform" },
  "service-requests": { pathname: "/admin/support/service-requests" },
  "vps-plans": { pathname: "/admin/catalog/vps-plans" },
  "volume-pricing": { pathname: "/admin/catalog/volume-pricing" },
  "reserved-ip-pricing": { pathname: "/admin/catalog/reserved-ip-pricing" },
  "enhance-hosting": { pathname: "/admin/hosting" },
  "enhance-fleet": { pathname: "/admin/hosting/fleet" },
  "enhance-plans": { pathname: "/admin/hosting/plans" },
  "enhance-subscriptions": { pathname: "/admin/hosting/subscriptions" },
  billing: { pathname: "/admin/billing" },
  "egress-credits": { pathname: "/admin/billing/egress-credits" },
  refunds: { pathname: "/admin/billing/refunds" },
  coupons: { pathname: "/admin/billing/coupons" },
  "tax-rules": { pathname: "/admin/billing/tax-rules" },
  "blog-management": { pathname: "/admin/content/blog" },
  "blog-categories": { pathname: "/admin/content/blog/categories" },
  "blog-tags": { pathname: "/admin/content/blog/tags" },
  documentation: { pathname: "/admin/content/documentation" },
  "faq-management": { pathname: "/admin/content/faq" },
  announcements: { pathname: "/admin/comms/announcements" },
  "email-templates": { pathname: "/admin/comms/email-templates" },
  "discord-webhooks": { pathname: "/admin/comms/discord" },
  "slack-webhooks": { pathname: "/admin/comms/slack" },
  "feature-toggles": { pathname: "/admin/catalog/product-availability" },
  "security-controls": { pathname: "/admin/system/security" },
  "rate-limiting": { pathname: "/admin/system/security", search: "?tab=rate-limits" },
  "fraud-protection": { pathname: "/admin/system/security", search: "?tab=fraud" },
  "ip-rules": { pathname: "/admin/system/security", search: "?tab=fraudlabspro" },
  maintenance: { pathname: "/admin/system/maintenance" },
  theme: { pathname: "/admin/system/theme" },
  "activity-log": { pathname: "/admin/system/activity" },
  reports: { pathname: "/admin/billing/reports" },
  automation: { pathname: "/admin/operations/automation" },
};

/** Legacy networking query key `netTab` → new `tab`. */
export const ADMIN_NETWORKING_TAB_ALIASES: Record<string, string> = {
  rdns: "rdns",
  ips: "ips",
  vlans: "vlans",
  firewalls: "firewalls",
  assign: "assign",
  share: "share",
};

/** Legacy security hash/tab aliases → canonical `tab` query values. */
export const ADMIN_SECURITY_TAB_ALIASES: Record<string, string> = {
  "rate-limiting": "rate-limits",
  "rate-limits": "rate-limits",
  "fraud-protection": "fraud",
  fraud: "fraud",
  "org-rate-limits": "org-rate-limits",
  fraudlabspro: "fraudlabspro",
  accounts: "accounts",
  "ip-rules": "fraudlabspro",
  traffic: "traffic",
  "ip-activity": "ip-activity",
  "api-keys": "api-keys",
  "devices-ips": "devices-ips",
  access: "access",
  parity: "access",
};

export function resolveAdminHashRedirect(
  hashRaw: string,
  search: string,
): AdminLegacyRedirect | null {
  const hash = hashRaw.replace(/^#/, "").toLowerCase().trim();
  if (!hash) return null;

  const base = ADMIN_HASH_REDIRECTS[hash];
  if (!base) return null;

  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  // Preserve ticket deep-link onto support.
  if (hash === "support" || base.pathname === "/admin/support") {
    const ticketId = params.get("ticketId");
    if (ticketId) {
      return {
        pathname: "/admin/support",
        search: `?ticketId=${encodeURIComponent(ticketId)}`,
      };
    }
  }

  // Networking: netTab → tab
  if (hash === "networking" || base.pathname === "/admin/compute/networking") {
    const netTab = params.get("netTab") ?? params.get("tab");
    if (netTab && ADMIN_NETWORKING_TAB_ALIASES[netTab]) {
      return {
        pathname: "/admin/compute/networking",
        search: `?tab=${ADMIN_NETWORKING_TAB_ALIASES[netTab]}`,
      };
    }
  }

  // Security: secTab or hash alias already encoded in base.search
  if (base.pathname === "/admin/system/security") {
    const secTab = params.get("secTab") ?? params.get("tab");
    if (secTab) {
      const canonical =
        ADMIN_SECURITY_TAB_ALIASES[secTab] ??
        (secTab === "rate-limiting" ? "rate-limits" : secTab);
      return {
        pathname: "/admin/system/security",
        search: `?tab=${encodeURIComponent(canonical)}`,
      };
    }
  }

  return base;
}
