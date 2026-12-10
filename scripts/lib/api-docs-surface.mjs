/**
 * Customer programmable API surface — shared by audit-api-docs and
 * gen-openapi.
 *
 * /api-docs serves this catalog to everyone (admins are customers
 * too). The committed docs/openapi.* stays the full internal spec.
 */

/** Prefixes a sk_live_* key can call (compute writes are still denied). */
export const CLIENT_API_PREFIXES = [
  "/api/vps",
  "/api/platform",
  "/api/reserved-ips",
  "/api/firewalls",
  "/api/payments",
  "/api/invoices",
  "/api/egress",
  "/api/hosting",
  "/api/ssh-keys",
  "/api/support",
  "/api/organizations",
  "/api/api-keys",
  "/api/auth/api-keys",
];

/** Mirror of COMPUTE_RESOURCE_PREFIXES in api/routes/apiKeys/middleware.ts */
export const COMPUTE_RESOURCE_PREFIXES = [
  "/api/vps",
  "/api/platform",
  "/api/reserved-ips",
  "/api/firewalls",
];

/**
 * Admin-only paths that may lack `requireAdmin` in the AST (inline role check).
 * Also used to force `admin: true` / `x-admin` on the manifest and spec.
 */
export const ADMIN_DENY_PATHS = [
  "/api/organizations/all",
  "/api/health/detailed",
  "/api/health/config-validation",
  "/api/health/metrics",
  "/api/health/rate-limiting",
];

export function normalizeApiPath(value) {
  if (!value) return "/";
  let path = String(value).split("?")[0];
  path = path.replace(/\{([^}]+)\}/g, ":$1");
  path = path.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) {
    path = path.slice(0, -1);
  }
  if (!path.startsWith("/")) {
    path = `/${path}`;
  }
  return path;
}

export function matchesPrefix(path, prefix) {
  const normalized = normalizeApiPath(path);
  const base = normalizeApiPath(prefix);
  return normalized === base || normalized.startsWith(`${base}/`);
}

export function isAdminApiPath(path) {
  return matchesPrefix(path, "/api/admin");
}

export function isAdminDenyPath(path) {
  const normalized = normalizeApiPath(path);
  if (isAdminApiPath(normalized)) return true;
  if (matchesPrefix(normalized, "/api/egress/admin")) return true;
  return ADMIN_DENY_PATHS.some((denied) => normalizeApiPath(denied) === normalized);
}

export function isComputeMutationRoute(route) {
  const method = String(route?.method || "").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return false;
  }
  return COMPUTE_RESOURCE_PREFIXES.some((prefix) =>
    matchesPrefix(route?.path, prefix),
  );
}

export function resolveRouteAdmin(route) {
  return Boolean(route?.admin) || isAdminDenyPath(route?.path);
}

export function isClientApiRoute(route) {
  const method = String(route?.method || "GET").toUpperCase();
  const path = normalizeApiPath(route?.path);
  const admin = resolveRouteAdmin({ ...route, path });
  const dashboardOnly =
    Boolean(route?.dashboardOnly) || isComputeMutationRoute({ method, path });

  if (dashboardOnly) return false;
  if (admin) return false;
  return CLIENT_API_PREFIXES.some((prefix) => matchesPrefix(path, prefix));
}
