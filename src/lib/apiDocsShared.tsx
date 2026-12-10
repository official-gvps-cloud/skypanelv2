// Shared data source for the authenticated /api-docs explorer.
// Endpoint catalog stays in sync via docs:api:sync / audit-api-docs.mjs.

import React from "react";
import {
  Lock,
  Code2,
  DollarSign,
  HelpCircle,
  Mail,
  Palette,
  Activity,
  Server,
  Zap,
  BookOpen,
  FileText,
  Network,
} from "lucide-react";
import { ACTIVE_API_ROUTE_MANIFEST } from "@/lib/apiRouteManifest";
import { BRAND_NAME } from "@/lib/brand";

// ── Types ────────────────────────────────────────────────────────────────────

export type EndpointDefinition = {
  method: string;
  path: string;
  description: string;
  auth?: boolean;
  admin?: boolean;
  /** Mutating compute endpoint — denied for sk_live_* API keys (dashboard session required). */
  dashboardOnly?: boolean;
  /** Customer programmable API — same catalog on /api-docs for every role. */
  client?: boolean;
  /** Send X-Organization-ID with Try It / cURL. */
  requiresOrganization?: boolean;
  body?: unknown;
  params?: Record<string, unknown>;
  response?: unknown;
};

export type SectionDefinition = {
  title: string;
  base: string;
  description: string;
  icon?: React.ReactNode;
  endpoints: EndpointDefinition[];
};

export type EndpointKey = `${string} ${string}`;
export type ActiveRoute = (typeof ACTIVE_API_ROUTE_MANIFEST)[number];

/** True when a manifest route (or absolute API path) is admin-only. */
export const isAdminApiPath = (path: string): boolean =>
  path === "/api/admin" || path.startsWith("/api/admin/");

export const resolveEndpointAdmin = (
  route: ActiveRoute | undefined,
  absolutePath: string,
  sectionApiBase?: string,
  sectionTitle?: string,
): boolean => {
  if (route?.admin) return true;
  if (isAdminApiPath(absolutePath)) return true;
  if (sectionApiBase && isAdminApiPath(sectionApiBase)) return true;
  if (sectionTitle?.startsWith("Admin ")) return true;
  return false;
};

// ── Constants ────────────────────────────────────────────────────────────────

export const methodStyles: Record<string, string> = {
  GET: "bg-emerald-500/10 text-emerald-700 border-emerald-200 dark:text-emerald-400 dark:border-emerald-800",
  POST: "bg-blue-500/10 text-blue-700 border-blue-200 dark:text-blue-400 dark:border-blue-800",
  PUT: "bg-amber-500/10 text-amber-700 border-amber-200 dark:text-amber-400 dark:border-amber-800",
  PATCH: "bg-purple-500/10 text-purple-700 border-purple-200 dark:text-purple-400 dark:border-purple-800",
  DELETE: "bg-red-500/10 text-red-700 border-red-200 dark:text-red-400 dark:border-red-800",
  DEFAULT: "bg-muted text-foreground border-border",
};

// ── Utility Functions ────────────────────────────────────────────────────────

export const formatJson = (value: unknown) => JSON.stringify(value, null, 2);

const normalizePath = (value: string): string => {
  if (!value) {
    return "/";
  }
  const collapsed = value.replace(/\/{2,}/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
};

export const extractApiPathFromBase = (base: string): string => {
  try {
    const parsed = new URL(base);
    return normalizePath(parsed.pathname);
  } catch {
    return normalizePath(base.replace(/^https?:\/\/[^/]+/i, ""));
  }
};

const endpointKey = (method: string, path: string): EndpointKey =>
  `${method.toUpperCase()} ${normalizePath(path)}` as EndpointKey;

const sectionEndpointKey = (
  sectionApiBase: string,
  endpoint: EndpointDefinition,
): EndpointKey => endpointKey(endpoint.method, `${sectionApiBase}${endpoint.path}`);

const routeRelativePath = (routePath: string, sectionApiBase: string): string => {
  if (routePath === sectionApiBase) {
    return "/";
  }
  const suffix = routePath.slice(sectionApiBase.length);
  if (!suffix) {
    return "/";
  }
  return suffix.startsWith("/") ? suffix : `/${suffix}`;
};

const assignSectionForRoute = (
  route: ActiveRoute,
  sectionApiBases: string[],
  sectionTitles: string[],
): number | null => {
  const candidates: number[] = [];
  for (let i = 0; i < sectionApiBases.length; i++) {
    const base = sectionApiBases[i];
    if (route.path === base || route.path.startsWith(`${base}/`)) {
      candidates.push(i);
    }
  }

  if (candidates.length === 0) {
    return null;
  }
  if (candidates.length === 1) {
    return candidates[0];
  }

  const vpsCandidates = candidates.filter((idx) =>
    sectionTitles[idx].startsWith("VPS "),
  );
  if (vpsCandidates.length > 0) {
    if (
      /^\/api\/vps\/(plans|providers|regions|stackscripts)(\/|$)/.test(route.path)
    ) {
      const match = vpsCandidates.find((idx) =>
        sectionTitles[idx].includes("Catalog"),
      );
      if (match !== undefined) {
        return match;
      }
    }

    if (
      route.path.includes("/networking") ||
      route.path.includes("/rdns") ||
      route.path.includes("/ipam")
    ) {
      const match = vpsCandidates.find((idx) =>
        sectionTitles[idx].includes("Networking"),
      );
      if (match !== undefined) {
        return match;
      }
    }

    const lifecycleMatch = vpsCandidates.find((idx) =>
      sectionTitles[idx].includes("Lifecycle"),
    );
    if (lifecycleMatch !== undefined) {
      return lifecycleMatch;
    }
  }

  return candidates.sort(
    (a, b) => sectionApiBases[b].length - sectionApiBases[a].length,
  )[0];
};

const getAutoSectionBase = (routePath: string): string => {
  const parts = routePath.split("/").filter(Boolean);
  if (parts.length >= 2) {
    return `/${parts[0]}/${parts[1]}`;
  }
  return "/api/misc";
};

const getAutoSectionTitle = (basePath: string): string => {
  if (basePath === "/api/contact") {
    return "Contact";
  }
  if (basePath === "/api/faq") {
    return "FAQ & Updates";
  }
  if (basePath === "/api/pricing") {
    return "Pricing";
  }
  const suffix = basePath.replace(/^\/api\//, "");
  if (!suffix) {
    return "Additional APIs";
  }
  const words = suffix
    .split("/")
    .flatMap((part) => part.split("-"))
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.join(" ");
};


export const absoluteDocPath = (
  sectionBase: string,
  relativePath: string,
): string => {
  const basePath = extractApiPathFromBase(sectionBase);
  if (relativePath === "/" || relativePath === "") return basePath;
  return `${basePath.replace(/\/$/, "")}${relativePath.startsWith("/") ? relativePath : `/${relativePath}`}`;
};

/** Org header is required for product APIs; key CRUD and org listing are user-scoped. */
export const routeRequiresOrganization = (absolutePath: string): boolean => {
  const path = normalizePath(absolutePath);
  if (path === "/api/organizations") return false;
  if (path === "/api/api-keys" || path.startsWith("/api/api-keys/")) return false;
  if (path === "/api/auth/api-keys" || path.startsWith("/api/auth/api-keys/")) {
    return false;
  }
  return true;
};

const getAutoSectionIcon = (basePath: string): React.ReactNode => {
  switch (basePath) {
    case "/api/contact":
      return <Mail className="h-4 w-4" />;
    case "/api/faq":
      return <HelpCircle className="h-4 w-4" />;
    case "/api/pricing":
      return <DollarSign className="h-4 w-4" />;
    case "/api/theme":
      return <Palette className="h-4 w-4" />;
    default:
      return <Code2 className="h-4 w-4" />;
  }
};

export const syncSectionsWithActiveRoutes = (
  baseSections: SectionDefinition[],
  apiBase: string,
): SectionDefinition[] => {
  const sectionApiBases = baseSections.map((section) =>
    extractApiPathFromBase(section.base),
  );
  const sectionTitles = baseSections.map((section) => section.title);

  const manualKeyToSectionIndex = new Map<EndpointKey, number>();
  for (let i = 0; i < baseSections.length; i++) {
    const section = baseSections[i];
    const sectionApiBase = sectionApiBases[i];
    for (const endpoint of section.endpoints) {
      manualKeyToSectionIndex.set(sectionEndpointKey(sectionApiBase, endpoint), i);
    }
  }

  const routeByKey = new Map<EndpointKey, ActiveRoute>();
  const routeKeysBySection = baseSections.map(() => new Set<EndpointKey>());
  const unmatchedRoutes: ActiveRoute[] = [];

  for (const route of ACTIVE_API_ROUTE_MANIFEST) {
    if (!route.client) continue;

    const key = endpointKey(route.method, route.path);
    routeByKey.set(key, route);

    const mappedSectionIndex = manualKeyToSectionIndex.get(key);
    if (mappedSectionIndex !== undefined) {
      routeKeysBySection[mappedSectionIndex].add(key);
      continue;
    }

    const inferredSectionIndex = assignSectionForRoute(
      route,
      sectionApiBases,
      sectionTitles,
    );
    if (inferredSectionIndex !== null) {
      routeKeysBySection[inferredSectionIndex].add(key);
    } else {
      unmatchedRoutes.push(route);
    }
  }

  const syncedBaseSections = baseSections
    .map((section, sectionIndex) => {
      const sectionApiBase = sectionApiBases[sectionIndex];
      const activeKeys = routeKeysBySection[sectionIndex];
      const activeManualEndpoints = section.endpoints
        .filter((endpoint) =>
          activeKeys.has(sectionEndpointKey(sectionApiBase, endpoint)),
        )
        .map((endpoint) => {
          const key = sectionEndpointKey(sectionApiBase, endpoint);
          const route = routeByKey.get(key);
          const absolutePath = normalizePath(`${sectionApiBase}${endpoint.path}`);
          return {
            ...endpoint,
            auth: route ? route.protected : endpoint.auth,
            dashboardOnly: route ? route.dashboardOnly : endpoint.dashboardOnly,
            client: route ? route.client : false,
            requiresOrganization: routeRequiresOrganization(absolutePath),
            admin: resolveEndpointAdmin(
              route,
              absolutePath,
              sectionApiBase,
              section.title,
            ),
          };
        });

      const existingKeys = new Set(
        activeManualEndpoints.map((endpoint) =>
          sectionEndpointKey(sectionApiBase, endpoint),
        ),
      );

      const missingAutoEndpoints = Array.from(activeKeys)
        .filter((key) => !existingKeys.has(key))
        .map((key) => routeByKey.get(key))
        .filter((route): route is ActiveRoute => Boolean(route))
        .sort((a, b) =>
          `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`),
        )
        .map((route) => ({
          method: route.method,
          path: routeRelativePath(route.path, sectionApiBase),
          description:
            "Auto-discovered endpoint from the current server route registry.",
          auth: route.protected,
          dashboardOnly: route.dashboardOnly,
          client: route.client,
          requiresOrganization: routeRequiresOrganization(route.path),
          admin: resolveEndpointAdmin(
            route,
            route.path,
            sectionApiBase,
            section.title,
          ),
          response: { success: true },
        }));

      // Client surface only — same catalog for every role. dashboardOnly
      // compute writes and admin/internal routes never reach this list.
      const endpoints = [...activeManualEndpoints, ...missingAutoEndpoints].filter(
        (endpoint) => endpoint.client === true && !endpoint.dashboardOnly,
      );
      if (section.title === "Authentication & Profile") {
        return {
          ...section,
          title: "API Keys",
          description:
            "Create, list, rotate, and revoke sk_live_* keys for programmatic access.",
          endpoints,
        };
      }
      return {
        ...section,
        endpoints,
      };
    })
    .filter((section) => section.endpoints.length > 0);

  if (unmatchedRoutes.length === 0) {
    return syncedBaseSections;
  }

  const unmatchedByBase = new Map<string, ActiveRoute[]>();
  for (const route of unmatchedRoutes) {
    const basePath = getAutoSectionBase(route.path);
    if (!unmatchedByBase.has(basePath)) {
      unmatchedByBase.set(basePath, []);
    }
    unmatchedByBase.get(basePath)?.push(route);
  }

  const autoSections: SectionDefinition[] = Array.from(unmatchedByBase.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([basePath, routes]) => {
      const title = getAutoSectionTitle(basePath);
      return {
        title,
        base: `${apiBase}${basePath.replace(/^\/api/, "")}`,
        description:
          "Automatically generated from currently mounted backend routes.",
        icon: getAutoSectionIcon(basePath),
        endpoints: routes
          .sort((a, b) =>
            `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`),
          )
          .map((route) => ({
            method: route.method,
            path: routeRelativePath(route.path, basePath),
            description:
              "Auto-discovered endpoint from the current server route registry.",
            auth: route.protected,
            dashboardOnly: route.dashboardOnly,
            client: route.client,
            requiresOrganization: routeRequiresOrganization(route.path),
            admin: resolveEndpointAdmin(route, route.path, basePath, title),
            response: { success: true },
          }))
          .filter((endpoint) => endpoint.client === true && !endpoint.dashboardOnly),
      };
    })
    .filter((section) => section.endpoints.length > 0);

  return [...syncedBaseSections, ...autoSections];
};


export const buildCurlCommand = (
  base: string,
  endpoint: EndpointDefinition,
  options?: { organizationId?: string },
) => {
  const query = endpoint.params
    ? new URLSearchParams(
      Object.entries(endpoint.params).map(([key, value]) => [
        key,
        value === undefined || value === null ? "" : String(value),
      ]),
    ).toString()
    : "";

  const url = query
    ? `${base}${endpoint.path}?${query}`
    : `${base}${endpoint.path}`;

  const lines = [`curl -X ${endpoint.method} "${url}"`];

  if (endpoint.auth) {
    lines.push('-H "X-API-Key: sk_live_YOUR_API_KEY"');
  }

  if (endpoint.requiresOrganization) {
    lines.push(
      `-H "X-Organization-ID: ${options?.organizationId || "YOUR_ORGANIZATION_ID"}"`,
    );
  }

  if (endpoint.body) {
    lines.push('-H "Content-Type: application/json"');
    lines.push(`-d '${JSON.stringify(endpoint.body)}'`);
  }

  return lines
    .map((line, index) => (index === 0 ? line : `  ${line}`))
    .join(" \\\n");
};

// ── Base Sections Builder ───────────────────────────────────────────────────

export const buildBaseSections = (apiBase: string): SectionDefinition[] => [
      {
        title: "Authentication & Profile",
        base: `${apiBase}/auth`,
        description: "User authentication, session management, and profile settings.",
        icon: <Lock className="h-4 w-4" />,
        endpoints: [
          {
            method: "POST",
            path: "/register",
            description:
              "Create a new customer account. No session is issued until the email is verified — an 8-digit verification code is emailed and must be confirmed via POST /verify-email.",
            auth: false,
            body: {
              email: "admin@example.com",
              password: "Sup3rSecure!",
              firstName: "Sky",
              lastName: "Panel",
            },
            response: {
              message: "Verification code sent",
              email: "admin@example.com",
              requiresVerification: true,
            },
          },
          {
            method: "POST",
            path: "/login",
            description:
              "Authenticate an existing user. Sets an HttpOnly auth cookie and also returns the token in the body.",
            auth: false,
            body: {
              email: "admin@example.com",
              password: "Sup3rSecure!",
            },
            response: {
              message: "Login successful",
              token: "jwt_token_here",
              user: {
                id: "user_123",
                email: "admin@example.com",
                firstName: "Sky",
                lastName: "Panel",
                role: "owner",
              },
            },
          },
          {
            method: "POST",
            path: "/refresh",
            description:
              "Refresh the JWT token for the authenticated session. Sets a new HttpOnly auth cookie.",
            auth: true,
            body: {},
            response: {
              token: "new_jwt_token",
              user: {
                id: "user_123",
                email: "admin@example.com",
                firstName: "Sky",
                lastName: "Panel",
                role: "owner",
              },
            },
          },
          {
            method: "GET",
            path: "/me",
            description:
              "Get currently authenticated user information. Uses optional auth, so unauthenticated callers receive { user: null }. Also rotates the cookie token.",
            auth: false,
            params: {},
            response: {
              user: {
                id: "user_123",
                email: "admin@example.com",
                firstName: "Sky",
                lastName: "Panel",
                role: "owner",
              },
              token: "jwt_token_here",
            },
          },
          {
            method: "POST",
            path: "/verify-password",
            description:
              "Verify user password before sensitive operations (SSH access, deletion).",
            auth: true,
            body: {
              password: "Sup3rSecure!",
            },
            response: {
              success: true,
              verified: true,
            },
          },
          {
            method: "GET",
            path: "/sessions",
            description:
              "List active sessions (devices) for the current user. Each entry is marked isCurrent when its id matches the caller's JWT jti.",
            auth: true,
            params: {},
            response: {
              sessions: [
                {
                  id: "jti_abc123",
                  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
                  ipAddress: "203.0.113.10",
                  createdAt: "2026-07-01T12:00:00Z",
                  lastSeenAt: "2026-07-19T18:00:00Z",
                  isCurrent: true,
                },
              ],
            },
          },
          {
            method: "DELETE",
            path: "/sessions/:id",
            description:
              "Revoke a single session (log out one other device). The current session cannot be revoked here — use /logout instead (returns 400 cannot_revoke_current).",
            auth: true,
            body: {},
            response: {
              message: "Session revoked",
            },
          },
          {
            method: "DELETE",
            path: "/sessions",
            description:
              "Revoke all other sessions (log out every other device) while keeping the current session active.",
            auth: true,
            body: {},
            response: {
              message: "Other sessions revoked",
              revokedCount: 2,
            },
          },
          {
            method: "POST",
            path: "/logout",
            description: "Clear the auth cookie and end the server-side session.",
            auth: true,
            body: {},
            response: {
              message: "Logout successful",
            },
          },
          {
            method: "PUT",
            path: "/profile",
            description:
              "Update profile attributes such as display name, phone number, or preferred timezone.",
            auth: true,
            body: {
              firstName: "Sky",
              lastName: "Panel",
              phone: "+1-555-555-0100",
              timezone: "America/New_York",
            },
            response: {
              user: {
                id: "user_123",
                email: "admin@example.com",
                firstName: "Sky",
                lastName: "Panel",
                phone: "+1-555-555-0100",
                timezone: "America/New_York",
              },
            },
          },

          {
            method: "PUT",
            path: "/password",
            description:
              "Change the account password after verifying the existing credentials.",
            auth: true,
            body: {
              currentPassword: "Sup3rSecure!",
              newPassword: "N3wSecurePass!",
            },
            response: {
              message: "Password changed successfully",
            },
          },
          {
            method: "PUT",
            path: "/preferences",
            description:
              "Persist account preferences: notification channels, security flags, and displayCurrency (presentation only; ledger stays USD).",
            auth: true,
            body: {
              notifications: { emailNotifications: true, billingAlerts: false },
              displayCurrency: "CAD",
            },
            response: {
              preferences: {
                notifications: { emailNotifications: true, billingAlerts: false },
                displayCurrency: "CAD",
              },
            },
          },
          {
            method: "GET",
            path: "/api-keys",
            description: "List API keys scoped to the authenticated user.",
            
            params: {}, auth: true,
            response: {
              apiKeys: [
                {
                  id: "key_123",
                  name: "production",
                  token: "sk_live_************************",
                  createdAt: "2026-10-20T12:00:00Z",
                  lastUsedAt: "2026-10-25T08:30:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/api-keys",
            description: "Issue a new API key for programmatic access.",
            auth: true,
            body: {
              name: "automation",
            },
            response: {
              apiKey: {
                id: "key_456",
                name: "automation",
                token: "sk_live_************************",
                createdAt: "2026-10-26T09:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/api-keys/:id",
            description: "Revoke an API key immediately.",
            
            
            body: {}, auth: true,
            response: {
              message: "API key revoked successfully",
            },
          },
          {
            method: "POST",
            path: "/forgot-password",
            description:
              "Initiate the password reset workflow by emailing an 8-digit recovery code. Returns the same message regardless of whether the email exists to prevent enumeration.",
            auth: false,
            body: {
              email: "admin@example.com",
            },
            response: {
              message:
                "If an account exists with this email address, a password reset link has been sent.",
            },
          },
          {
            method: "POST",
            path: "/reset-password",
            description:
              "Complete the reset flow using the 8-digit code and a new password.",
            auth: false,
            body: {
              email: "admin@example.com",
              token: "12345678",
              password: "N3wSecurePass!",
            },
            response: {
              message: "Password reset successfully",
            },
          },
          {
            method: "POST",
            path: "/verify-email",
            description:
              "Complete signup by confirming the email verification code. Sets the HttpOnly auth cookie on success.",
            auth: false,
            body: {
              email: "admin@example.com",
              token: "verification_token_here",
            },
            response: {
              message: "Email verified successfully",
              token: "jwt_token_here",
              user: {
                id: "user_123",
                email: "admin@example.com",
                firstName: "Sky",
                lastName: "Panel",
                role: "owner",
              },
            },
          },
          {
            method: "POST",
            path: "/resend-verification",
            description:
              "Resend the email verification code. Returns a generic message regardless of account state to avoid leaking which emails are registered.",
            auth: false,
            body: { email: "admin@example.com" },
            response: {
              message:
                "If the account exists and is unverified, a new verification code has been sent.",
            },
          },
          {
            method: "POST",
            path: "/2fa/setup",
            description: "Initialize 2FA setup and return the TOTP secret plus a data-URI QR code.",
            auth: true,
            body: {},
            response: {
              secret: "JBSWY3DPEHPK3PXP",
              qrCode: "data:image/png;base64,iVBORw0KGgo...",
            },
          },
          {
            method: "POST",
            path: "/2fa/verify",
            description: "Confirm a 6-digit TOTP code to complete 2FA enrollment.",
            auth: true,
            body: {
              token: "123456",
            },
            response: {
              message: "2FA enabled successfully",
            },
          },
          {
            method: "POST",
            path: "/2fa/disable",
            description: "Disable 2FA for the authenticated user (requires password confirmation).",
            auth: true,
            body: {
              password: "Sup3rSecure!",
            },
            response: {
              message: "2FA disabled successfully",
            },
          },
          {
            method: "DELETE",
            path: "/api-keys/:id",
            description: "Revoke a specific API key by its ID.",
            auth: true,
            body: {},
            response: {
              message: "API key revoked successfully",
            },
          },
          {
            method: "POST",
            path: "/switch-organization",
            description: "Switch the active organization context for the authenticated session.",
            auth: true,
            body: {
              organizationId: "org_456",
            },
            response: {
              message: "Organization context switched successfully",
              user: {
                id: "user_123",
                email: "admin@example.com",
                firstName: "Sky",
                lastName: "Panel",
                role: "owner",
                phone: "+1-555-555-0100",
                timezone: "America/New_York",
                organizationId: "org_456",
                preferences: {},
                twoFactorEnabled: true,
                emailVerified: true,
              },
            },
          },
        ],
      },
      {
        title: "Enhance Web Hosting",
        base: `${apiBase}/hosting`,
        description:
          "Hosting plan catalog, subscription store, lifecycle, and Enhance panel SSO.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/status",
            description: "Check whether Enhance hosting is configured and available.",
            auth: false,
            params: {},
            response: { enabled: true, configured: true },
          },
          {
            method: "GET",
            path: "/plans",
            description: "List active hosting plans from the local catalog (DB-backed, not Enhance).",
            auth: true,
            params: {},
            response: {
              plans: [
                {
                  id: "plan_starter",
                  enhance_plan_id: "enh_plan_1",
                  name: "Starter Hosting",
                  description: "Single-site hosting for small projects.",
                  features: { databases: 1, email: true },
                  service_type: "shared",
                  price_monthly: 9.99,
                  is_reseller_plan: false,
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/regions",
            description: "List Enhance server groups exposed as hosting regions.",
            auth: true,
            params: {},
            response: {
              regions: [{ id: "group_us_east", name: "US East" }],
            },
          },
          {
            method: "GET",
            path: "/nameservers",
            description:
              "Return the platform DNS pool IPs, DNS-role servers, and branding nameserver hostnames for registrar setup.",
            auth: true,
            params: {},
            response: {
              ips: ["203.0.113.10", "203.0.113.11"],
              servers: [{ hostname: "ns1.example.com", ips: ["203.0.113.10"] }],
              nameservers: ["ns1.example.com", "ns2.example.com"],
            },
          },
          {
            method: "GET",
            path: "/staging-domain",
            description: "Return the configured staging/preview domain for the master org (null if unset).",
            auth: true,
            params: {},
            response: { stagingDomain: "preview.example.cloud" },
          },
          {
            method: "GET",
            path: "/services",
            description:
              "List hosting subscriptions for the active organization with plan metadata. Retroactively syncs primary IP from Enhance when missing.",
            auth: true,
            params: {},
            response: {
              services: [
                {
                  id: "host_001",
                  domain: "example.com",
                  status: "active",
                  enhance_website_id: "enh_web_1",
                  primary_ip: "203.0.113.12",
                  plan_id: "plan_starter",
                  plan_name: "Starter Hosting",
                  service_type: "shared",
                  price_monthly: 9.99,
                  enhance_plan_id: "enh_plan_1",
                  plan_features: { databases: 1 },
                  is_reseller_plan: false,
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/services/:id",
            description: "Fetch a single hosting subscription with plan metadata and synced primary IP.",
            auth: true,
            params: {},
            response: {
              service: {
                id: "host_001",
                domain: "example.com",
                status: "active",
                enhance_website_id: "enh_web_1",
                primary_ip: "203.0.113.12",
                plan_name: "Starter Hosting",
                price_monthly: 9.99,
                is_reseller_plan: false,
              },
            },
          },
          {
            method: "GET",
            path: "/services/:id/billing",
            description:
              "Return subscription billing: renewal amount, wallet balance, payment status, recent billing cycles and refunds.",
            auth: true,
            params: {},
            response: {
              billing: {
                subscriptionId: "host_001",
                domain: "example.com",
                planName: "Starter Hosting",
                renewalAmount: 9.99,
                currency: "USD",
                status: "active",
                paymentStatus: "current",
                nextBillingAt: "2026-11-26T00:00:00Z",
                lastBilledAt: "2026-10-26T00:00:00Z",
                latestFailureReason: null,
                cycles: [
                  {
                    id: "cycle_001",
                    cycle_type: "renewal",
                    period_start: "2026-10-26T00:00:00Z",
                    period_end: "2026-11-26T00:00:00Z",
                    amount: 9.99,
                    currency: "USD",
                    status: "paid",
                    failure_reason: null,
                    payment_transaction_id: "txn_001",
                    invoice_id: "inv_001",
                    refunded_amount: 0,
                    created_at: "2026-10-26T00:00:00Z",
                    invoice_number: "INV-2026-001",
                  },
                ],
                refunds: [],
              },
            },
          },
          {
            method: "GET",
            path: "/services/:id/bandwidth",
            description:
              "Return current-month bandwidth usage from Enhance. Caches for up to 12h unless refreshCache=true.",
            auth: true,
            params: { refreshCache: false },
            response: {
              bandwidth: {
                used: 1250000000,
                limit: 100000000000,
                percentage: 1.25,
                monthlyTransferBytes: 1250000000,
                transferQuotaBytes: 100000000000,
                transferUnlimited: false,
                transferTrackedUsageBytes: 1250000000,
                refreshRequested: false,
                cacheNote:
                  "Usage figures update automatically.",
                billingPeriod: { label: "Current calendar month", source: "Enhance subscription bandwidth endpoint" },
                resellerNote: "For reseller plans, the usage shown may cover all subscriptions under your account.",
                metricsMonthToDate: {
                  start: "2026-10-01T00:00:00Z",
                  end: "2026-10-31T23:59:59Z",
                  granularity: "day",
                  items: [],
                  bytesReceived: 800000000,
                  bytesSent: 450000000,
                  uniqueHits: 12000,
                  botHits: 3000,
                  totalHits: 15000,
                  totalBytes: 1250000000,
                },
                metricsError: null,
              },
            },
          },
          {
            method: "POST",
            path: "/purchase",
            description:
              "Provision a hosting subscription. Charges the main wallet, creates the Enhance customer/subscription/website, and issues the first invoice. Staging purchases send domain as label.suffix plus useStagingDomain; Enhance receives only the label.",
            auth: true,
            body: { planId: "plan_starter", domain: "example.com", regionId: "group_us_east" },
            response: {
              subscription: { id: "host_001", domain: "example.com", status: "active" },
              invoiceId: "inv_001",
              credentialsCreated: true,
              credentialsEmailed: true,
            },
          },
          {
            method: "POST",
            path: "/services/:id/push-live",
            description:
              "Make a staging website live on a customer-owned domain. Maps the domain, sets it primary, then calls Enhance push-live. Body requires domain.",
            auth: true,
            body: { domain: "example.com" },
            response: { success: true, domain: "example.com" },
          },
          {
            method: "POST",
            path: "/services/:id/cancel",
            description:
              "Cancel a hosting subscription: deletes the Enhance website and subscription, marks it cancelled locally, and issues a prorated refund to the main wallet.",
            auth: true,
            body: {},
            response: {
              success: true,
              refund_id: "refund_001",
            },
          },
          {
            method: "POST",
            path: "/sso",
            description:
              "Create an Enhance control-panel SSO URL for the active organization's member. Resolves a stale member id automatically.",
            auth: true,
            body: {},
            response: { url: "https://enhance.example.com/sso/token" },
          },
          {
            method: "GET",
            path: "/services/:id/database-capabilities",
            description:
              "Probe the website's canUse block for available database flavors, connection IPs, and per-flavor quotas. On failure returns null capabilities so the UI can render an empty state.",
            auth: true,
            params: {},
            response: {
              capabilities: { mysqlKind: "mariadb", postgresql: true },
              connectionInfo: {
                mysqlTcpIp: "203.0.113.40",
                postgresqlTcpIp: "203.0.113.41",
                unixUser: "u12345",
              },
              databaseLimits: {
                mysql: { used: 1, limit: 5, unlimited: false },
                postgresql: { used: 0, limit: 2, unlimited: false },
              },
            },
          },
          {
            method: "GET",
            path: "/openclaw/:id/info",
            description:
              "Return OpenClaw install info. Managers get the raw gateway token; view-only callers get tokenPresent instead. Device pairing is always required (Enhance 12.25.8+ removed token-only auth).",
            auth: true,
            params: {},
            response: {
              token: "oc_token_abc123",
            },
          },
          {
            method: "GET",
            path: "/openclaw/:id/sso",
            description: "Return an SSO URL into the OpenClaw dashboard (requires hosting_manage).",
            auth: true,
            params: {},
            response: { url: "https://openclaw.example.com/sso?token=..." },
          },
          {
            method: "GET",
            path: "/openclaw/:id/devices",
            description: "List pending and paired OpenClaw devices for the website.",
            auth: true,
            params: {},
            response: {
              pending: [{ requestId: "req_001", name: "MacBook Pro", createdAt: "2026-07-19T12:00:00Z" }],
              paired: [{ deviceId: "dev_001", name: "Studio", pairedAt: "2026-07-01T00:00:00Z" }],
            },
          },
          {
            method: "PUT",
            path: "/openclaw/:id/devices/approve",
            description: "Approve a pending OpenClaw device by requestId.",
            auth: true,
            body: { requestId: "req_001" },
            response: { success: true, message: "Device approved" },
          },
          {
            method: "POST",
            path: "/openclaw/:id/rotate-token",
            description: "Rotate the OpenClaw gateway access token and return the new value.",
            auth: true,
            body: {},
            response: { token: "oc_token_rotated_xyz" },
          },
          {
            method: "GET",
            path: "/openclaw/:id/provider-keys",
            description:
              "List configured LLM provider API keys. Managers get raw values; viewers get presence-only booleans.",
            auth: true,
            params: {},
            response: {
              openAi: "sk-…",
              xAi: null,
              anthropic: "sk-ant-…",
              gemini: null,
              openrouter: null,
            },
          },
          {
            method: "PUT",
            path: "/openclaw/:id/provider-keys",
            description:
              "Set OpenClaw provider API keys (openAi, xAi, anthropic, gemini, openrouter). Only string values are forwarded.",
            auth: true,
            body: {
              openAi: "sk-new-key",
              anthropic: "sk-ant-new-key",
            },
            response: { success: true, message: "Provider keys updated" },
          },
          {
            method: "GET",
            path: "/openclaw/:id/models",
            description:
              "List available OpenClaw agents for the App Manager picker (historically named models). Falls back to a Default agent entry on gateway failure.",
            auth: true,
            params: {},
            response: {
              models: [
                { id: "main", label: "Default agent" },
                { id: "research", label: "Research agent" },
              ],
            },
          },
        ],
      },
      {
        title: "Hosting — Website & PHP",
        base: `${apiBase}/hosting/web`,
        description:
          "Website settings, PHP configuration, extensions, ionCube, Redis, .htaccess, metrics, and file-manager access for an Enhance website (:id = subscription id).",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/website",
            description:
              "Fetch the Enhance website object with normalized suspension status (isSuspended, normalizedStatus).",
            auth: true,
            params: {},
            response: {
              id: "enh_web_1",
              domain: "example.com",
              status: "active",
              isSuspended: false,
              normalizedStatus: "active",
            },
          },
          {
            method: "PATCH",
            path: "/:id/website",
            description:
              "Update website settings. Use isSuspended (boolean) or status ('suspended'|'active') to control suspension. Re-fetches and returns the normalized website.",
            auth: true,
            body: { isSuspended: false },
            response: { id: "enh_web_1", domain: "example.com", normalizedStatus: "active" },
          },
          {
            method: "PUT",
            path: "/:id/website",
            description: "Legacy alias for PATCH /:id/website — same body and response.",
            auth: true,
            body: { isSuspended: false },
            response: { id: "enh_web_1", normalizedStatus: "active" },
          },
          {
            method: "GET",
            path: "/:id/webserver-kind",
            description: "Return the detected webserver kind for the website.",
            auth: true,
            params: {},
            response: { kind: "openLiteSpeed" },
          },
          {
            method: "POST",
            path: "/:id/file-manager",
            description: "Return a one-click file-manager URL (filerd + access token).",
            auth: true,
            body: {},
            response: {
              url: "https://enhance.example.com/filerd/?accessToken=abc123",
              filerdAddress: "filerd.example.com",
            },
          },
          {
            method: "GET",
            path: "/:id/metrics",
            description: "Return Enhance website metrics for a time range (passthrough from Enhance).",
            auth: true,
            params: { start: "2026-10-01T00:00:00Z", end: "2026-10-31T23:59:59Z", granularity: "day" },
            response: { items: [] },
          },
          {
            method: "GET",
            path: "/:id/php",
            description: "Return the website's LSPHP settings (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { version: "8.2" },
          },
          {
            method: "PUT",
            path: "/:id/php",
            description: "Update LSPHP settings (passthrough payload to Enhance).",
            auth: true,
            body: { version: "8.2" },
            response: { version: "8.2" },
          },
          {
            method: "POST",
            path: "/:id/php/restart",
            description: "Restart the website's PHP-FPM/LSPHP pool.",
            auth: true,
            body: {},
            response: { success: true, message: "PHP pool restarted" },
          },
          {
            method: "GET",
            path: "/:id/php/error-log",
            description: "Return the PHP error log text.",
            auth: true,
            params: {},
            response: { log: "[previous lines...]" },
          },
          {
            method: "GET",
            path: "/:id/php/extensions",
            description: "List currently enabled PHP extensions.",
            auth: true,
            params: {},
            response: { extensions: ["imagick", "intl"] },
          },
          {
            method: "GET",
            path: "/:id/php/extensions/available",
            description: "List PHP extensions available to enable.",
            auth: true,
            params: {},
            response: { extensions: ["redis", "gd"] },
          },
          {
            method: "GET",
            path: "/:id/php/extensions/built-in",
            description: "List always-on built-in PHP extensions.",
            auth: true,
            params: {},
            response: { extensions: ["pdo", "pdo_mysql"] },
          },
          {
            method: "POST",
            path: "/:id/php/extensions/:name",
            description: "Enable a PHP extension by name.",
            auth: true,
            body: {},
            response: { success: true, message: "PHP extension enabled" },
          },
          {
            method: "DELETE",
            path: "/:id/php/extensions/:name",
            description: "Disable a PHP extension by name.",
            auth: true,
            body: {},
            response: { success: true, message: "PHP extension disabled" },
          },
          {
            method: "GET",
            path: "/:id/php/ini",
            description: "List PHP ini key/value overrides.",
            auth: true,
            params: {},
            response: { items: [{ key: "upload_max_filesize", value: "64M" }] },
          },
          {
            method: "PUT",
            path: "/:id/php/ini/:key",
            description: "Set a PHP ini override. Body is the raw value or { value }.",
            auth: true,
            body: { value: "128M" },
            response: { success: true, message: "PHP ini override set" },
          },
          {
            method: "DELETE",
            path: "/:id/php/ini/:key",
            description: "Remove a PHP ini override.",
            auth: true,
            body: {},
            response: { success: true, message: "PHP ini override removed" },
          },
          {
            method: "GET",
            path: "/:id/ioncube",
            description: "Return whether ionCube Loader is enabled.",
            auth: true,
            params: {},
            response: { enabled: true },
          },
          {
            method: "PUT",
            path: "/:id/ioncube",
            description: "Enable or disable ionCube Loader. Body is a boolean or { enabled }.",
            auth: true,
            body: { enabled: true },
            response: { success: true, enabled: true },
          },
          {
            method: "GET",
            path: "/:id/redis",
            description:
              "Return Redis cache state, plan eligibility, and available operations.",
            auth: true,
            params: {},
            response: {
              enabled: true,
              allowed: true,
              status: "available",
              operations: [
                { method: "GET", operationId: "getWebsiteRedisState", enhancePath: "/v2/websites/{website_id}/redis" },
                { method: "PUT", operationId: "setWebsiteRedisState", enhancePath: "/v2/websites/{website_id}/redis" },
              ],
            },
          },
          {
            method: "PUT",
            path: "/:id/redis",
            description:
              "Enable or disable Redis for the website. Returns 403 if the hosting plan does not allow Redis.",
            auth: true,
            body: { enabled: true },
            response: {
              success: true,
              enabled: true,
              allowed: true,
              status: "available",
              operations: [],
            },
          },
          {
            method: "GET",
            path: "/:id/htaccess",
            description: "Return .htaccess rewrite rules (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { items: [{ from: "/old", to: "/new" }] },
          },
          {
            method: "PATCH",
            path: "/:id/htaccess",
            description: "Replace .htaccess rewrite rules.",
            auth: true,
            body: { items: [{ from: "/old", to: "/new" }] },
            response: { success: true, message: ".htaccess rewrites updated" },
          },
          {
            method: "GET",
            path: "/:id/htaccess/ips",
            description: "Return the .htaccess IP rule (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { kind: "allowlist", ips: ["198.51.100.0/24"] },
          },
          {
            method: "PUT",
            path: "/:id/htaccess/ips",
            description: "Update the .htaccess IP rule.",
            auth: true,
            body: { kind: "allowlist", ips: ["198.51.100.0/24"] },
            response: { success: true, message: ".htaccess IP rule updated" },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/nginx-fastcgi",
            description: "Return whether FastCGI cache is enabled for the domain.",
            auth: true,
            params: {},
            response: { enabled: true },
          },
          {
            method: "PUT",
            path: "/:id/domains/:domainId/nginx-fastcgi",
            description: "Enable or disable FastCGI cache. Body is a boolean or { enabled }.",
            auth: true,
            body: { enabled: true },
            response: { success: true, enabled: true },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/nginx-fastcgi",
            description: "Purge the FastCGI cache for the domain.",
            auth: true,
            body: {},
            response: { success: true, message: "FastCGI cache purged" },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/nginx-fastcgi/excluded-paths",
            description: "List FastCGI cache excluded paths.",
            auth: true,
            params: {},
            response: { paths: ["/wp-admin/*"] },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/nginx-fastcgi/excluded-paths",
            description: "Add a FastCGI cache excluded path. Body is a path string or { path }.",
            auth: true,
            body: { path: "/wp-admin/*" },
            response: { success: true, message: "Excluded path added" },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/nginx-fastcgi/excluded-paths",
            description: "Remove a FastCGI cache excluded path. Requires a 'path' query param.",
            auth: true,
            body: {},
            params: { path: "/wp-admin/*" },
            response: { success: true, message: "Excluded path removed" },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/modsec-status",
            description: "Return whether ModSecurity is enabled for the domain.",
            auth: true,
            params: {},
            response: { enabled: true },
          },
          {
            method: "PUT",
            path: "/:id/domains/:domainId/modsec-status",
            description: "Enable or disable ModSecurity. Body is a boolean or { enabled }.",
            auth: true,
            body: { enabled: true },
            response: { success: true, enabled: true },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/vhost",
            description: "Return the domain's custom vhost config contents and target webserver.",
            auth: true,
            params: {},
            response: { contents: "<VirtualHost ...>", webserver: "apache" },
          },
          {
            method: "PUT",
            path: "/:id/domains/:domainId/vhost",
            description: "Set the domain's vhost config. webserver must be 'apache' or 'nginx'.",
            auth: true,
            body: { contents: "<VirtualHost ...>", webserver: "apache" },
            response: { success: true, message: "Vhost updated" },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/vhost",
            description: "Remove the domain's custom vhost. Body requires { webserver }.",
            auth: true,
            body: { webserver: "apache" },
            response: { success: true, message: "Custom vhost removed" },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/webserver-rewrites",
            description: "Return webserver rewrites for the domain.",
            auth: true,
            params: {},
            response: { rewrites: [{ from: "/old", to: "/new" }] },
          },
          {
            method: "PUT",
            path: "/:id/domains/:domainId/webserver-rewrites",
            description: "Replace webserver rewrites for the domain.",
            auth: true,
            body: { rewrites: [{ from: "/old", to: "/new" }] },
            response: { success: true, message: "Webserver rewrites updated" },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/webserver-rewrites",
            description: "Delete a webserver rewrite. Requires a 'path' query param.",
            auth: true,
            body: {},
            params: { path: "/old" },
            response: { success: true, message: "Webserver rewrite deleted" },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/mail-ssl",
            description: "Start Let's Encrypt mail SSL certificate generation (202 Accepted).",
            auth: true,
            body: {},
            response: { success: true, message: "Mail SSL certificate generation started" },
          },
        ],
      },
      {
        title: "Hosting — Domains & DNS",
        base: `${apiBase}/hosting/dns`,
        description:
          "Domain mappings, DNS zones, records, DNSSEC, and Cloudflare token integration for an Enhance website (:id = subscription id, :domainId = Enhance domain mapping id).",
        icon: <Network className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/domains",
            description:
              "List domain mappings for the website. Pass withSsl=true to include cert metadata. Includes Cloudflare connection status when available.",
            auth: true,
            params: { withSsl: "true" },
            response: {
              domains: [
                {
                  id: "dom_1",
                  domain: "example.com",
                  is_primary: true,
                  mappingKind: "primary",
                  documentRoot: "/public",
                  cert: null,
                  sslActive: true,
                  forceSsl: false,
                  cloudflareStatus: "Connected",
                  cloudflareFriendlyName: "Production Cloudflare",
                  cloudflareTokenId: "cf_key_1",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/domains",
            description:
              "Add a mapped domain (parked/alias). Rejects staging/preview hostnames and domains already in use.",
            auth: true,
            body: { domain: "www.example.com" },
            response: { id: "dom_2", domain: "www.example.com" },
          },
          {
            method: "PUT",
            path: "/:id/domains/primary",
            description:
              "Set the primary domain. Updates the local subscription domain to match. Body requires domainId.",
            auth: true,
            body: { domainId: "dom_1" },
            response: { success: true, domain: "example.com" },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId",
            description: "Remove a domain mapping.",
            auth: true,
            body: {},
            response: { success: true, message: "Domain mapping removed" },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/dns",
            description: "Return the DNS zone with normalized records.",
            auth: true,
            params: {},
            response: {
              domain: "example.com",
              origin: "example.com",
              soa: null,
              dnssecDsRecords: null,
              dnssecDnskeyRecords: null,
              records: [
                { id: "rec_1", type: "A", name: "@", value: "203.0.113.12", ttl: 3600, proxy: false },
              ],
            },
          },
          {
            method: "PATCH",
            path: "/:id/domains/:domainId/dns",
            description: "Patch the DNS zone (records/SOA). Body is forwarded to Enhance.",
            auth: true,
            body: { records: [{ type: "A", name: "@", value: "203.0.113.13", ttl: 3600, proxy: false }] },
            response: { success: true, message: "DNS zone updated" },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/dns-query",
            description: "Resolve DNS records for the domain (passthrough from Enhance).",
            auth: true,
            params: { resolveDepth: "2" },
            response: { records: [] },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/dns/records",
            description: "Create a DNS record. Use 'type' in the body (mapped to Enhance 'kind').",
            auth: true,
            body: { type: "A", name: "www", value: "203.0.113.12", ttl: 3600, proxy: false },
            response: { id: "rec_2", type: "A", name: "www", value: "203.0.113.12", ttl: 3600, proxy: false },
          },
          {
            method: "PATCH",
            path: "/:id/domains/:domainId/dns/records/:recordId",
            description: "Update a DNS record.",
            auth: true,
            body: { type: "A", name: "www", value: "203.0.113.13", ttl: 3600, proxy: false },
            response: { id: "rec_2", type: "A", name: "www", value: "203.0.113.13", ttl: 3600, proxy: false },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/dns/records/:recordId",
            description: "Delete a DNS record.",
            auth: true,
            body: {},
            response: { success: true, message: "DNS record deleted" },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/dnssec",
            description: "Enable DNSSEC on the domain zone.",
            auth: true,
            body: {},
            response: { success: true, message: "DNSSEC enabled" },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/dnssec",
            description: "Disable DNSSEC on the domain zone.",
            auth: true,
            body: {},
            response: { success: true, message: "DNSSEC disabled" },
          },
          {
            method: "GET",
            path: "/:id/cloudflare",
            description: "List Cloudflare API tokens for the customer Enhance org (tokens are obfuscated).",
            auth: true,
            params: {},
            response: {
              keys: [
                {
                  id: "cf_key_1",
                  token: "••••••••",
                  friendlyName: "Production Cloudflare",
                  updatedAt: "2026-01-01",
                  lastSync: null,
                  lastMessage: null,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/cloudflare",
            description: "Add a Cloudflare API token (BYO). Body requires token and friendlyName.",
            auth: true,
            body: { token: "cf_api_token", friendlyName: "Production Cloudflare" },
            response: { id: "cf_key_1" },
          },
          {
            method: "PUT",
            path: "/:id/cloudflare/:keyId",
            description: "Update a Cloudflare API token or friendly name.",
            auth: true,
            body: { friendlyName: "Renamed token" },
            response: { success: true },
          },
          {
            method: "DELETE",
            path: "/:id/cloudflare/:keyId",
            description: "Delete a Cloudflare API token from the Enhance org.",
            auth: true,
            body: {},
            response: { success: true },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/cloudflare",
            description: "Get the Cloudflare token attached to a domain (obfuscated).",
            auth: true,
            params: {},
            response: { id: "cf_key_1", token: "••••••••", friendlyName: "Production Cloudflare" },
          },
          {
            method: "PUT",
            path: "/:id/domains/:domainId/cloudflare",
            description: "Attach an org Cloudflare token to a domain. Body requires keyId.",
            auth: true,
            body: { keyId: "cf_key_1" },
            response: { success: true },
          },
          {
            method: "DELETE",
            path: "/:id/domains/:domainId/cloudflare",
            description: "Detach the Cloudflare token from a domain.",
            auth: true,
            body: {},
            response: { success: true },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/cloudflare/nameservers",
            description: "Return Cloudflare nameservers and sync status for the domain.",
            auth: true,
            params: {},
            response: { nameServers: ["ns1.cloudflare.com", "ns2.cloudflare.com"], status: "active" },
          },
        ],
      },
      {
        title: "Hosting — SSL",
        base: `${apiBase}/hosting/ssl`,
        description:
          "Let's Encrypt and custom certificate management per mapped domain (:id = subscription id, :domainId = domain mapping id).",
        icon: <Lock className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/domains/:domainId/ssl",
            description: "Return the SSL certificate state for the domain.",
            auth: true,
            params: {},
            response: { ssl: { id: "cert_1" }, sslActive: true, forceSsl: false },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/ssl",
            description: "Request Let's Encrypt certificate generation (202 Accepted).",
            auth: true,
            body: {},
            response: { success: true, message: "Let's Encrypt certificate generation started" },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/ssl/upload",
            description: "Upload a custom SSL certificate (body forwarded to Enhance).",
            auth: true,
            body: { certificate: "-----BEGIN CERTIFICATE-----...", privateKey: "-----BEGIN PRIVATE KEY-----..." },
            response: { id: "cert_2" },
          },
          {
            method: "PUT",
            path: "/:id/domains/:domainId/force_ssl",
            description: "Toggle Force HTTPS. Body is a boolean, { enabled }, or { forceSsl }.",
            auth: true,
            body: { enabled: true },
            response: { success: true, forceSsl: true },
          },
          {
            method: "GET",
            path: "/:id/domains/:domainId/mail_ssl",
            description: "Return the mail SSL certificate state (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { id: "mail_cert_1" },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/mail_ssl",
            description: "Request Let's Encrypt mail certificate generation (202 Accepted).",
            auth: true,
            body: {},
            response: { success: true, message: "Mail Let's Encrypt certificate generation started" },
          },
          {
            method: "POST",
            path: "/:id/domains/:domainId/mail_ssl/upload",
            description: "Upload a custom mail SSL certificate (body forwarded to Enhance).",
            auth: true,
            body: { certificate: "-----BEGIN CERTIFICATE-----...", privateKey: "-----BEGIN PRIVATE KEY-----..." },
            response: { id: "mail_cert_2" },
          },
        ],
      },
      {
        title: "Hosting — Email",
        base: `${apiBase}/hosting/email`,
        description:
          "Mailbox and alias management for an Enhance website (:id = subscription id, :emailAddress = mailbox/alias).",
        icon: <Mail className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/domains",
            description: "List domains eligible for email (excludes staging/preview/internal domains).",
            auth: true,
            params: {},
            response: {
              domains: [
                { id: "dom_1", domain: "example.com", is_primary: true, mappingKind: "primary", emailEligible: true },
              ],
              excludedCount: 1,
              stagingDomains: ["preview.example.cloud"],
              note: "Email creation can only use customer-owned domains mapped to this website in Enhance.",
            },
          },
          {
            method: "GET",
            path: "/:id/emails",
            description: "List mailboxes and aliases with quotas, forwarders, and SSO availability.",
            auth: true,
            params: {},
            response: {
              emails: [
                {
                  address: "info@example.com",
                  mailboxName: "info",
                  aliases: ["sales@example.com"],
                  forwarders: ["owner@example.com"],
                  status: "active",
                  hasMailbox: true,
                  quota: 1024,
                  quotaUsage: 120,
                  forwardersCount: 1,
                  autorespondersCount: 0,
                  isCatchAll: false,
                  createdAt: "2026-01-01T00:00:00Z",
                  ssoAvailable: true,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/emails",
            description:
              "Create a mailbox/alias. Provide username/address + domainId (or address only), plus password and/or forwarders.",
            auth: true,
            body: {
              username: "info",
              domainId: "dom_1",
              mailboxPassword: "Sup3rSecure!",
              quota: 1024,
              aliases: ["sales@example.com"],
              forwarders: ["owner@example.com"],
            },
            response: { success: true, result: { address: "info@example.com" } },
          },
          {
            method: "GET",
            path: "/:id/emails/:emailAddress",
            description: "Fetch a single mailbox/alias (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { address: "info@example.com", quota: { total: 1024, usage: 120 } },
          },
          {
            method: "PATCH",
            path: "/:id/emails/:emailAddress",
            description: "Update mailbox fields (name, password, quota, forwarders, aliases, catch-all, etc.).",
            auth: true,
            body: { quota: 2048, forwarders: ["owner@example.com"] },
            response: { address: "info@example.com", quota: { total: 2048 } },
          },
          {
            method: "DELETE",
            path: "/:id/emails/:emailAddress",
            description: "Delete a mailbox/alias.",
            auth: true,
            body: {},
            response: { success: true, message: "Mailbox/alias deleted" },
          },
          {
            method: "GET",
            path: "/:id/emails/:emailAddress/client-conf",
            description: "Return auto-configured IMAP/SMTP/POP3 connection details for the mailbox.",
            auth: true,
            params: {},
            response: {
              username: "info@example.com",
              imapServer: "mail.example.com",
              imapPort: 993,
              imapSSL: true,
              smtpServer: "mail.example.com",
              smtpPort: 465,
              smtpSSL: true,
              pop3Server: "mail.example.com",
              pop3Port: 995,
              pop3SSL: true,
              imap: { host: "mail.example.com", port: 993, ssl: true, tls: true, username: "info@example.com" },
              smtp: { host: "mail.example.com", port: 465, ssl: true, tls: true, username: "info@example.com" },
              pop3: { host: "mail.example.com", port: 995, ssl: true, tls: true, username: "info@example.com" },
            },
          },
          {
            method: "GET",
            path: "/:id/emails/:emailAddress/sso",
            description: "Return a one-click SSO URL into the Enhance webmail/panel for the mailbox.",
            auth: true,
            params: {},
            response: { url: "https://enhance.example.com/mail/sso?token=abc" },
          },
          {
            method: "GET",
            path: "/:id/emails/:emailAddress/autoresponder",
            description: "Return the autoresponder config for the mailbox (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { enabled: true, subject: "Out of office", message: "..." },
          },
          {
            method: "POST",
            path: "/:id/emails/:emailAddress/autoresponder",
            description: "Create the autoresponder (body forwarded to Enhance).",
            auth: true,
            body: { enabled: true, subject: "Out of office", message: "..." },
            response: { enabled: true },
          },
          {
            method: "DELETE",
            path: "/:id/emails/:emailAddress/autoresponder",
            description: "Delete the autoresponder.",
            auth: true,
            body: {},
            response: { success: true, message: "Autoresponder deleted" },
          },
          {
            method: "GET",
            path: "/:id/emails/:emailAddress/spam-thresholds",
            description: "Return spam threshold settings (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { spamScore: 5, highSpamScore: 10 },
          },
          {
            method: "PUT",
            path: "/:id/emails/:emailAddress/spam-thresholds",
            description: "Update spam thresholds (body forwarded to Enhance).",
            auth: true,
            body: { spamScore: 6, highSpamScore: 12 },
            response: { success: true, message: "Spam thresholds updated" },
          },
        ],
      },
      {
        title: "Hosting — MySQL/MariaDB",
        base: `${apiBase}/hosting/mysql`,
        description:
          "MySQL/MariaDB databases, users, privileges, and phpMyAdmin SSO for an Enhance website (:id = subscription id, :dbName / :username). The same endpoints serve both MySQL and MariaDB; the flavor is determined by the server's `canUse.mysqlKind`.",
        icon: <Code2 className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/mysql-dbs",
            description: "List MySQL databases for the website.",
            auth: true,
            params: {},
            response: {
              databases: [{ id: "db_1", name: "wordpress", size: 52428800, createdAt: "2026-01-01T00:00:00Z" }],
            },
          },
          {
            method: "POST",
            path: "/:id/mysql-dbs",
            description: "Create a MySQL database (body forwarded to Enhance, typically { name }).",
            auth: true,
            body: { name: "wordpress" },
            response: { success: true, result: { name: "wordpress" } },
          },
          {
            method: "GET",
            path: "/:id/mysql-dbs/:dbName/sql",
            description: "Return a download path for a database SQL export.",
            auth: true,
            params: {},
            response: { path: "/tmp/export.sql" },
          },
          {
            method: "POST",
            path: "/:id/mysql-dbs/:dbName/sql",
            description:
              "Upload a SQL dump into a MySQL database (multipart field name must be 'sql'). Optional force=true overwrites existing data.",
            auth: true,
            body: { force: false, sql: "(multipart file upload)" },
            response: { success: true, message: "SQL uploaded" },
          },
          {
            method: "GET",
            path: "/:id/mysql-dbs/:dbName/sso",
            description: "Return a phpMyAdmin SSO URL for the database.",
            auth: true,
            params: { shouldRedirect: false },
            response: { url: "https://enhance.example.com/pma/sso?db=wordpress" },
          },
          {
            method: "DELETE",
            path: "/:id/mysql-dbs/:dbName",
            description: "Delete a MySQL database.",
            auth: true,
            body: {},
            response: { success: true, message: "Database deleted" },
          },
          {
            method: "GET",
            path: "/:id/mysql-users",
            description: "List MySQL users with access hosts and grants.",
            auth: true,
            params: {},
            response: {
              users: [
                {
                  username: "wp_user",
                  dbId: "db_1",
                  accessHosts: ["localhost"],
                  authPlugin: "mysql_native_password",
                  grants: {},
                  createdAt: "2026-01-01T00:00:00Z",
                  isEphemeral: false,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/mysql-users",
            description: "Create a MySQL user (body forwarded to Enhance).",
            auth: true,
            body: { username: "wp_user", password: "Sup3rSecure!", database: "wordpress" },
            response: { success: true, result: { username: "wp_user" } },
          },
          {
            method: "PUT",
            path: "/:id/mysql-users/:username",
            description: "Update a MySQL user's password/access hosts (body forwarded to Enhance).",
            auth: true,
            body: { password: "N3wSecurePass!" },
            response: { success: true, message: "MySQL user updated" },
          },
          {
            method: "DELETE",
            path: "/:id/mysql-users/:username",
            description: "Delete a MySQL user.",
            auth: true,
            body: {},
            response: { success: true, message: "MySQL user deleted" },
          },
          {
            method: "PUT",
            path: "/:id/mysql-users/:username/privileges",
            description: "Update a MySQL user's privileges (body forwarded to Enhance).",
            auth: true,
            body: { privileges: ["SELECT", "INSERT"] },
            response: { success: true, message: "Privileges updated" },
          },
          {
            method: "POST",
            path: "/:id/mysql-users/:username/access-hosts",
            description: "Add access hosts for a MySQL user.",
            auth: true,
            body: { accessHosts: ["10.0.0.5"] },
            response: { success: true, message: "Access hosts added" },
          },
          {
            method: "DELETE",
            path: "/:id/mysql-users/:username/access-hosts",
            description: "Remove access hosts from a MySQL user.",
            auth: true,
            body: { accessHosts: ["10.0.0.5"] },
            response: { success: true, message: "Access hosts removed" },
          },
        ],
      },
      {
        title: "Hosting — PostgreSQL",
        base: `${apiBase}/hosting/postgresql`,
        description:
          "PostgreSQL databases and users for an Enhance website that has PostgreSQL enabled (:id = subscription id, :dbName / :username). Availability is gated on the website's `canUse.postgresql` flag; PostgreSQL has no SSO, SQL upload/download, access-hosts, or granular grant presets — privileges grant full admin on a database.",
        icon: <Code2 className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/postgresql-dbs",
            description: "List PostgreSQL databases for the website.",
            auth: true,
            params: {},
            response: {
              databases: [{ id: "pg_1", name: "appdb", size: 8192, createdAt: "2026-01-01T00:00:00Z" }],
            },
          },
          {
            method: "POST",
            path: "/:id/postgresql-dbs",
            description: "Create a PostgreSQL database.",
            auth: true,
            body: { name: "appdb" },
            response: { success: true, result: { name: "appdb" } },
          },
          {
            method: "DELETE",
            path: "/:id/postgresql-dbs/:dbName",
            description: "Delete a PostgreSQL database.",
            auth: true,
            body: {},
            response: { success: true, message: "Database deleted" },
          },
          {
            method: "GET",
            path: "/:id/postgresql-users",
            description: "List PostgreSQL users with the databases they have admin privileges on.",
            auth: true,
            params: {},
            response: {
              users: [{ username: "app_admin", privs: ["appdb"], createdAt: "2026-01-01T00:00:00Z" }],
            },
          },
          {
            method: "POST",
            path: "/:id/postgresql-users",
            description: "Create a PostgreSQL user.",
            auth: true,
            body: { username: "app_admin", password: "Sup3rSecure!" },
            response: { success: true, result: { username: "app_admin" } },
          },
          {
            method: "PATCH",
            path: "/:id/postgresql-users/:username",
            description: "Update a PostgreSQL user's password.",
            auth: true,
            body: { password: "N3wSecurePass!" },
            response: { success: true, message: "Password updated" },
          },
          {
            method: "DELETE",
            path: "/:id/postgresql-users/:username",
            description: "Delete a PostgreSQL user.",
            auth: true,
            body: {},
            response: { success: true, message: "User deleted" },
          },
          {
            method: "POST",
            path: "/:id/postgresql-users/:username/privileges",
            description: "Grant a PostgreSQL user full admin privileges on a database.",
            auth: true,
            body: { dbName: "appdb" },
            response: { success: true, message: "Privileges granted", dbName: "appdb" },
          },
          {
            method: "DELETE",
            path: "/:id/postgresql-users/:username/privileges/:dbName",
            description: "Revoke a PostgreSQL user's privileges on a database.",
            auth: true,
            body: {},
            response: { success: true, message: "Privileges revoked", dbName: "appdb" },
          },
        ],
      },
      {
        title: "Hosting — FTP",
        base: `${apiBase}/hosting/ftp`,
        description: "FTP user management for an Enhance website (:id = subscription id, :username = FTP account).",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/ftp-users",
            description: "List FTP users for the website.",
            auth: true,
            params: {},
            response: { users: [{ account: "uploader", homeDir: "/var/www" }] },
          },
          {
            method: "POST",
            path: "/:id/ftp-users",
            description:
              "Create an FTP user. Accepts account/username, password, and homeDir/homeDirectory. Optional createHome=true query.",
            auth: true,
            body: { account: "uploader", password: "Sup3rSecure!", homeDir: "/var/www/uploads" },
            response: { success: true, result: { account: "uploader" } },
          },
          {
            method: "PATCH",
            path: "/:id/ftp-users/:username",
            description: "Update an FTP user's password and/or home directory.",
            auth: true,
            body: { password: "N3wSecurePass!" },
            response: { success: true, updated: "uploader" },
          },
          {
            method: "DELETE",
            path: "/:id/ftp-users/:username",
            description: "Delete an FTP user. Optional deleteHome=true query.",
            auth: true,
            body: {},
            response: { success: true, deleted: "uploader" },
          },
        ],
      },
      {
        title: "Hosting — SSH Keys",
        base: `${apiBase}/hosting/ssh`,
        description: "Website SSH key management and SSH password for an Enhance website (:id = subscription id).",
        icon: <Lock className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/ssh-keys",
            description: "List SSH keys authorized for the website (passthrough from Enhance).",
            auth: true,
            params: { sanitize: true },
            response: { keys: [{ id: "k_1", name: "deploy", key: "ssh-ed25519 AAAA..." }] },
          },
          {
            method: "POST",
            path: "/:id/ssh-keys",
            description: "Add an SSH key (body forwarded to Enhance).",
            auth: true,
            body: { name: "deploy", publicKey: "ssh-ed25519 AAAA..." },
            response: { id: "k_2", name: "deploy" },
          },
          {
            method: "PATCH",
            path: "/:id/ssh-keys/:keyId",
            description: "Update an SSH key (body forwarded to Enhance).",
            auth: true,
            body: { name: "deploy-renamed" },
            response: { success: true, updated: "k_1" },
          },
          {
            method: "DELETE",
            path: "/:id/ssh-keys/:keyId",
            description: "Remove an SSH key.",
            auth: true,
            body: {},
            response: { success: true, deleted: "k_1" },
          },
          {
            method: "POST",
            path: "/:id/ssh-password",
            description: "Set the website's SSH password. Body is newPassword or password.",
            auth: true,
            body: { newPassword: "Sup3rSecure!" },
            response: { success: true, message: "SSH password updated" },
          },
        ],
      },
      {
        title: "Hosting — Cron",
        base: `${apiBase}/hosting/cron`,
        description: "Crontab management for an Enhance website (:id = subscription id).",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/crontab",
            description: "Return the website crontab (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { entries: [{ schedule: "0 * * * *", command: "/usr/bin/true" }] },
          },
          {
            method: "PATCH",
            path: "/:id/crontab",
            description: "Replace the website crontab (body forwarded to Enhance).",
            auth: true,
            body: { entries: [{ schedule: "0 * * * *", command: "/usr/bin/true" }] },
            response: { success: true, message: "Crontab updated" },
          },
          {
            method: "DELETE",
            path: "/:id/crontab",
            description: "Clear the website crontab.",
            auth: true,
            body: {},
            response: { success: true, message: "Crontab cleared" },
          },
          {
            method: "GET",
            path: "/:id/container-cron-enabled",
            description:
              "Return whether the website can edit its own crontab from inside the container.",
            auth: true,
            params: {},
            response: { enabled: true },
          },
          {
            method: "PUT",
            path: "/:id/container-cron-enabled",
            description:
              "Enable or disable in-container crontab editing. Body is a boolean or { enabled }.",
            auth: true,
            body: { enabled: true },
            response: { enabled: true },
          },
        ],
      },
      {
        title: "Hosting — Backups",
        base: `${apiBase}/hosting/backups`,
        description:
          "On-demand and scheduled backup management with restore status and directory browsing (:id = subscription id, :backupId).",
        icon: <FileText className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/backups",
            description: "List backups with normalized status and component breakdown.",
            auth: true,
            params: {},
            response: {
              backups: [
                {
                  id: "bk_1",
                  startedAt: "2026-10-26T02:00:00Z",
                  finishedAt: "2026-10-26T02:05:00Z",
                  displayDate: "2026-10-26T02:00:00Z",
                  displayStatus: "successful",
                  components: {
                    files: { status: "successful", size: 52428800 },
                    databases: { status: "successful", size: 5242880, count: 1 },
                    emails: { status: "successful", size: 102400, count: 2 },
                  },
                  canRestore: true,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/backups",
            description: "Trigger an on-demand backup. Body forwarded to Enhance; includeEmails becomes a query param.",
            auth: true,
            body: { includeEmails: true },
            response: { id: "bk_2", status: "running" },
          },
          {
            method: "GET",
            path: "/:id/backups/:backupId",
            description: "Fetch a single backup. Optional storageKind query (enhance|s3).",
            auth: true,
            params: { storageKind: "enhance" },
            response: {
              backup: { id: "bk_1", displayStatus: "successful", canRestore: true, components: {} },
            },
          },
          {
            method: "PUT",
            path: "/:id/backups/:backupId",
            description: "Restore a backup. Body forwarded to Enhance; storageKind query optional.",
            auth: true,
            body: { includeEmails: false },
            response: { status: "running" },
          },
          {
            method: "DELETE",
            path: "/:id/backups/:backupId",
            description: "Delete a backup. Optional storageKind query.",
            auth: true,
            body: {},
            response: { success: true, message: "Backup deleted" },
          },
          {
            method: "GET",
            path: "/:id/backup-status",
            description: "Return the latest backup/restore operation status (null if none).",
            auth: true,
            params: {},
            response: {
              status: { id: "bk_1", displayStatus: "running", displayDate: "2026-10-26T02:00:00Z", components: {} },
            },
          },
          {
            method: "GET",
            path: "/:id/backups/:backupId/restore-status",
            description: "Return the restore status for a specific backup.",
            auth: true,
            params: {},
            response: { status: { id: "bk_1", displayStatus: "successful" } },
          },
          {
            method: "GET",
            path: "/:id/backups/:backupId/directory-tree",
            description: "Browse a backup's directory tree (paginated via 'offset' query).",
            auth: true,
            params: { offset: "0" },
            response: { nodes: [{ name: "public_html", type: "dir" }] },
          },
          {
            method: "GET",
            path: "/:id/backup/download",
            description:
              "Stream a backup archive as application/gzip. backupDownloadKind query selects 'website' or 'email'.",
            auth: true,
            params: { backupDownloadKind: "website" },
            response: { contentType: "application/gzip", body: "<binary stream>" },
          },
          {
            method: "POST",
            path: "/:id/backup/upload",
            description: "Upload a gzip backup archive (binary body, up to 512MB).",
            auth: true,
            body: { file: "<binary gzip archive>" },
            response: { success: true, message: "Backup archive uploaded" },
          },
          {
            method: "GET",
            path: "/:id/backups-disabled",
            description: "Return whether automatic backups are disabled for the website.",
            auth: true,
            params: {},
            response: { disabled: false },
          },
          {
            method: "PUT",
            path: "/:id/backups-disabled",
            description: "Enable or disable automatic backups. Body is a boolean or { disabled }.",
            auth: true,
            body: { disabled: false },
            response: { disabled: false },
          },
        ],
      },
      {
        title: "Hosting — Worker Processes (Runtime)",
        base: `${apiBase}/hosting/node`,
        description:
          "Worker processes (persistent apps) with runtime selection (Node.js / Custom / Laravel / PHP), Node version management (nvm), and logs for an Enhance website (:id = subscription id).",
        icon: <Zap className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/persistent-apps",
            description: "List worker processes for the website (each with appKind runtime, command, proxy).",
            auth: true,
            params: {},
            response: { items: [{ id: "app_1", appKind: "nodejs", command: "node server.js", startMode: "automatic", nodeVersion: "stable", proxyDetails: { path: "/api", port: 3000, allowWebSocketUpgrade: true } }] },
          },
          {
            method: "POST",
            path: "/:id/persistent-apps",
            description: "Launch a worker process. appKind picks the runtime (nodejs | generic | laravel | php | django | tomcat); body is validated then forwarded to Enhance.",
            auth: true,
            body: { appKind: "nodejs", command: "node server.js", startMode: "automatic", nodeVersion: "stable", proxyDetails: { path: "/api", port: 3000, allowWebSocketUpgrade: true } },
            response: { success: true, result: { id: "app_1" } },
          },
          {
            method: "PATCH",
            path: "/:id/persistent-apps/:appId",
            description: "Update a worker process (command, startMode, nodeVersion, workingDirectory, proxyDetails). appKind is immutable after creation.",
            auth: true,
            body: { startMode: "manual" },
            response: { success: true, result: { id: "app_1" } },
          },
          {
            method: "DELETE",
            path: "/:id/persistent-apps/:appId",
            description: "Delete a worker process.",
            auth: true,
            body: {},
            response: { success: true, message: "Worker process deleted" },
          },
          {
            method: "GET",
            path: "/:id/persistent-apps/:appId/log",
            description: "Return the worker process's log output (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { log: "App started on port 3000" },
          },
          {
            method: "POST",
            path: "/:id/nvm",
            description: "Install nvm on the website.",
            auth: true,
            body: {},
            response: { success: true, message: "nvm installed" },
          },
          {
            method: "GET",
            path: "/:id/node/possible-versions",
            description: "List Node versions available to install.",
            auth: true,
            params: {},
            response: { versions: ["18.19.0", "20.11.0", "22.3.0"] },
          },
          {
            method: "GET",
            path: "/:id/node/versions",
            description: "List Node versions currently installed.",
            auth: true,
            params: {},
            response: { versions: ["20.11.0"] },
          },
          {
            method: "POST",
            path: "/:id/node/versions",
            description: "Install a Node version. Body is a version string or { version }.",
            auth: true,
            body: { version: "22.3.0" },
            response: { success: true, message: "Node version installed" },
          },
          {
            method: "PUT",
            path: "/:id/node/versions/default",
            description: "Set the default Node version. Body is a version string or { version }.",
            auth: true,
            body: { version: "22.3.0" },
            response: { success: true, message: "Default Node version set" },
          },
        ],
      },
      {
        title: "Hosting — WordPress",
        base: `${apiBase}/hosting/wordpress`,
        description:
          "WordPress installations, plugins, themes, users, settings, and the public plugin/theme catalog (:id = subscription id, :appId = WordPress installation id).",
        icon: <BookOpen className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/catalog/plugins",
            description: "Search the public WordPress.org plugin catalog.",
            auth: true,
            params: { search: "seo", page: 1, perPage: 12 },
            response: {
              items: [
                {
                  kind: "plugin",
                  slug: "wordpress-seo",
                  name: "Yoast SEO",
                  version: "22.0",
                  rating: 98,
                  activeInstalls: 5000000,
                  shortDescription: "SEO for WordPress.",
                  imageUrl: "https://ps.w.org/wordpress-seo/assets/icon-128x128.png",
                },
              ],
              page: 1,
              perPage: 12,
              total: 1,
              pages: 1,
            },
          },
          {
            method: "GET",
            path: "/catalog/themes",
            description: "Search the public WordPress.org theme catalog.",
            auth: true,
            params: { search: "blog", page: 1, perPage: 12 },
            response: {
              items: [
                {
                  kind: "theme",
                  slug: "twentytwentyfour",
                  name: "Twenty Twenty-Four",
                  version: "1.0",
                  imageUrl: "https://ts.w.org/twentytwentyfour/screenshot.png",
                },
              ],
              page: 1,
              perPage: 12,
              total: 1,
              pages: 1,
            },
          },
          {
            method: "GET",
            path: "/:id/wordpress",
            description: "List WordPress installations on the website.",
            auth: true,
            params: {},
            response: {
              installations: [{ id: "wp_1", name: "Blog", path: "/blog", version: "6.5", status: "active" }],
            },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/settings",
            description: "Return WordPress settings (login access, auto-update mode).",
            auth: true,
            params: {},
            response: { settings: { loginAccess: [], autoUpdateCore: "minor" } },
          },
          {
            method: "PATCH",
            path: "/:id/wordpress/:appId/settings",
            description: "Update WordPress settings (autoUpdateCore major|minor, loginAccess list).",
            auth: true,
            body: { autoUpdateCore: "minor", loginAccess: ["admin@example.com"] },
            response: { success: true, message: "WordPress settings updated" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/maintenance-mode",
            description: "Return maintenance mode status.",
            auth: true,
            params: {},
            response: { status: "deactivated" },
          },
          {
            method: "PUT",
            path: "/:id/wordpress/:appId/maintenance-mode",
            description:
              "Toggle maintenance mode. Body accepts a boolean, 'activate'/'deactivate', or { mode|enabled }.",
            auth: true,
            body: { enabled: false },
            response: { success: true, status: "deactivated" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/users",
            description: "List WordPress users.",
            auth: true,
            params: {},
            response: {
              users: [{ id: "u_1", username: "admin", email: "admin@example.com", displayName: "Admin" }],
            },
          },
          {
            method: "POST",
            path: "/:id/wordpress/:appId/users",
            description: "Create a WordPress user. Requires login, name, password, email.",
            auth: true,
            body: { login: "editor", name: "Editor", password: "Sup3rSecure!", email: "editor@example.com" },
            response: { id: "u_2", username: "editor" },
          },
          {
            method: "PATCH",
            path: "/:id/wordpress/:appId/users/:userId",
            description: "Update a WordPress user's email, name, or password.",
            auth: true,
            body: { email: "editor2@example.com" },
            response: { id: "u_2" },
          },
          {
            method: "DELETE",
            path: "/:id/wordpress/:appId/users/:userId",
            description: "Delete a WordPress user.",
            auth: true,
            body: {},
            response: { success: true, message: "WordPress user deleted" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/users/:userId/sso",
            description: "Return a one-click SSO URL into WordPress admin for the user.",
            auth: true,
            params: {},
            response: { url: "https://example.com/wp-admin/sso?token=abc" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/plugins",
            description: "List installed plugins with status and available updates.",
            auth: true,
            params: { refreshCache: "true" },
            response: {
              plugins: [{ name: "wordpress-seo", title: "Yoast SEO", version: "22.0", status: "active", autoUpdate: "minor" }],
            },
          },
          {
            method: "POST",
            path: "/:id/wordpress/:appId/plugins",
            description: "Install a plugin by slug. Body: { pluginName } or { slug }.",
            auth: true,
            body: { pluginName: "wordpress-seo" },
            response: { success: true, message: "Plugin install started" },
          },
          {
            method: "PATCH",
            path: "/:id/wordpress/:appId/plugins/:pluginId",
            description: "Update plugin status or auto-update setting.",
            auth: true,
            body: { status: "active", autoUpdate: "minor" },
            response: { success: true, message: "Plugin updated" },
          },
          {
            method: "PATCH",
            path: "/:id/wordpress/:appId/plugins/:pluginId/version",
            description: "Update a plugin to its latest version.",
            auth: true,
            body: {},
            response: { success: true, message: "Plugin update started" },
          },
          {
            method: "DELETE",
            path: "/:id/wordpress/:appId/plugins/:pluginId",
            description: "Uninstall a plugin.",
            auth: true,
            body: {},
            response: { success: true, message: "Plugin deleted" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/themes",
            description: "List installed themes.",
            auth: true,
            params: { refreshCache: "true" },
            response: {
              themes: [{ name: "twentytwentyfour", version: "1.0", status: "active" }],
            },
          },
          {
            method: "POST",
            path: "/:id/wordpress/:appId/themes",
            description: "Install a theme by slug. Body: { name } or { slug }, optional { activate }.",
            auth: true,
            body: { name: "twentytwentyfour", activate: true },
            response: { success: true, message: "Theme install started" },
          },
          {
            method: "POST",
            path: "/:id/wordpress/:appId/themes/:themeId/update",
            description: "Update a theme to its latest version.",
            auth: true,
            body: {},
            response: { success: true, message: "Theme update started" },
          },
          {
            method: "POST",
            path: "/:id/wordpress/:appId/themes/:themeId/activate",
            description: "Activate an installed theme.",
            auth: true,
            body: {},
            response: { success: true, message: "Theme activated" },
          },
          {
            method: "PATCH",
            path: "/:id/wordpress/:appId/themes/:themeId/auto-update",
            description: "Toggle theme auto-update. Body is a boolean or { enabled }.",
            auth: true,
            body: { enabled: true },
            response: { success: true, enabled: true },
          },
          {
            method: "DELETE",
            path: "/:id/wordpress/:appId/themes/:themeId",
            description: "Delete an installed theme.",
            auth: true,
            body: {},
            response: { success: true, message: "Theme deleted" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/version",
            description: "Return the WordPress core version (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { version: "6.5" },
          },
          {
            method: "PATCH",
            path: "/:id/wordpress/:appId/version",
            description: "Update WordPress core version (passthrough from Enhance).",
            auth: true,
            body: {},
            response: { version: "6.5.2" },
          },
          {
            method: "GET",
            path: "/:id/wordpress/:appId/wp-config/:wpOption",
            description: "Return a wp-config option value (passthrough from Enhance).",
            auth: true,
            params: {},
            response: { value: "production" },
          },
          {
            method: "PUT",
            path: "/:id/wordpress/:appId/wp-config",
            description: "Set wp-config option(s) (body forwarded to Enhance).",
            auth: true,
            body: { WP_ENV: "production" },
            response: { success: true, message: "wp-config updated" },
          },
        ],
      },
      {
        title: "Hosting — Joomla & Apps",
        base: `${apiBase}/hosting/joomla`,
        description:
          "Joomla installations, users, and general Enhance app management. App endpoints live under /api/hosting/apps.",
        icon: <Code2 className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/joomla",
            description: "List Joomla installations on the website.",
            auth: true,
            params: {},
            response: {
              installations: [{ id: "j_1", name: "Portal", path: "/portal", version: "5.0", status: "active" }],
            },
          },
          {
            method: "GET",
            path: "/:id/joomla/:appId/info",
            description: "Return Joomla site info (version, counts).",
            auth: true,
            params: {},
            response: {
              info: { version: "5.0", siteUrl: "https://example.com/portal", pluginCount: 5, userCount: 3 },
            },
          },
          {
            method: "GET",
            path: "/:id/joomla/:appId/users",
            description: "List Joomla users.",
            auth: true,
            params: {},
            response: {
              users: [
                {
                  id: "u_1",
                  username: "admin",
                  name: "Admin",
                  email: "admin@example.com",
                  blocked: false,
                  superUser: true,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/joomla/:appId/users",
            description: "Create a Joomla user. Requires username, password, email.",
            auth: true,
            body: { username: "editor", password: "Sup3rSecure!", email: "editor@example.com" },
            response: { success: true, created: "editor" },
          },
          {
            method: "PATCH",
            path: "/:id/joomla/:appId/users/:username",
            description: "Update a Joomla user's username, email, or password.",
            auth: true,
            body: { email: "editor2@example.com" },
            response: { success: true, updated: "editor" },
          },
          {
            method: "DELETE",
            path: "/:id/joomla/:appId/users/:username",
            description: "Delete a Joomla user.",
            auth: true,
            body: {},
            response: { success: true, deleted: "editor" },
          },
        ],
      },
      {
        title: "Hosting — Applications",
        base: `${apiBase}/hosting/apps`,
        description:
          "Generic Enhance application management: installable catalog and installed apps on a website (:id = subscription id, :appId = installation id).",
        icon: <Code2 className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/:id/installable",
            description: "List one-click installable apps for the subscription (Enhance installable-apps).",
            auth: true,
            params: {},
            response: { apps: [{ id: "wordpress", name: "WordPress" }] },
          },
          {
            method: "GET",
            path: "/:id/apps",
            description: "List installed apps on the website (WordPress versions are enriched).",
            auth: true,
            params: {},
            response: { apps: [{ id: "wp_1", app: "wordpress", version: "6.5" }] },
          },
          {
            method: "POST",
            path: "/:id/apps",
            description: "Install an app (body forwarded to Enhance).",
            auth: true,
            body: { app: "wordpress" },
            response: { id: "wp_1" },
          },
          {
            method: "DELETE",
            path: "/:id/apps/:appId",
            description: "Uninstall an app. Optional backupBeforeOperation=true query.",
            auth: true,
            body: {},
            params: { backupBeforeOperation: true },
            response: { success: true, deleted: "wp_1" },
          },
        ],
      },
      {
        title: "Billing & Payments",
        base: `${apiBase}/payments`,
        description:
          "Wallet management, PayRam crypto top-ups, transaction history.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "POST",
            path: "/create-payment",
            description:
              "Create a PayRam crypto top-up intent. Returns the hosted checkout URL where the customer picks coin/network (BTC, ETH/USDC/USDT on Ethereum/Base/Polygon, TRX). The signed webhook credits the wallet at actual received USD.",
            auth: true,
            body: {
              amount: 100.0,
              currency: "USD",
              description: "Wallet top-up",
            },
            response: {
              success: true,
              referenceId: "c80f5363-0397-4761-aa1a-3155c3a21470",
              checkoutUrl: "https://pay.example.com/payments?reference_id=c80f5363-0397-4761-aa1a-3155c3a21470",
              expiresAt: "2026-10-11T14:55:00Z",
            },
          },
          {
            method: "GET",
            path: "/payram/config",
            description:
              "Crypto checkout limits for the Billing UI (minimum, maximum, and first-top-up cap in USD).",
            auth: true,
            params: {},
            response: {
              success: true,
              config: { minTopup: 5, maxTopup: 10000, firstTopupMax: 250 },
            },
          },
          {
            method: "GET",
            path: "/payram/intents/latest",
            description:
              "The organization's most recent crypto top-up intent, any status (return-page fallback and the pending-top-up resume banner — distinguishes credited-while-away from still-confirming from still-open).",
            auth: true,
            params: {},
            response: {
              success: true,
              intent: {
                id: "9f0d1b2c-1111-4222-8333-444455556666",
                referenceId: "c80f5363-0397-4761-aa1a-3155c3a21470",
                amountRequestedUsd: 100,
                status: "open",
                filledAmountUsd: null,
                currency: null,
                expiresAt: "2026-10-11T14:55:00Z",
                checkoutUrl: "https://pay.example.com/payments?reference_id=c80f5363-0397-4761-aa1a-3155c3a21470",
                creditedAt: null,
              },
            },
          },
          {
            method: "GET",
            path: "/payram/intents/:referenceId/status",
            description:
              "Poll a crypto top-up intent's status (open / partially_filled / filled / over_filled / cancelled) with on-chain confirmation progress. Stale non-terminal intents are reconciled against PayRam before answering.",
            auth: true,
            params: {},
            response: {
              success: true,
              intent: {
                id: "9f0d1b2c-1111-4222-8333-444455556666",
                referenceId: "c80f5363-0397-4761-aa1a-3155c3a21470",
                amountRequestedUsd: 100,
                status: "partially_filled",
                filledAmountUsd: 60,
                currency: "USDC",
                confirmationCurrent: 8,
                confirmationRequired: 12,
                expiresAt: "2026-10-11T14:55:00Z",
                checkoutUrl: "https://pay.example.com/payments?reference_id=c80f5363-0397-4761-aa1a-3155c3a21470",
                creditedAt: null,
              },
            },
          },
          {
            method: "GET",
            path: "/volumes",
            description:
              "Return volume storage pricing, the org's volumes, and their billing charges. Requires billing_view.",
            auth: true,
            params: {},
            response: {
              success: true,
              pricing: {
                is_active: true,
                per_gb_month: 0.1,
                per_gb_hour: 0.000138,
                min_size_gb: 10,
                max_size_gb: 10240,
              },
              volumes: [
                {
                  id: "vol_1",
                  label: "data",
                  size_gb: 50,
                  region: "us-east",
                  status: "active",
                  vps_id: "vps_001",
                  vps_label: "web-01",
                  monthly_cost: 5,
                  hourly_cost: 0.0069,
                  billed_to_date: "2026-10-26T00:00:00Z",
                },
              ],
              charges: [
                {
                  id: "chg_1",
                  volume_id: "vol_1",
                  volume_label: "data",
                  size_gb: 50,
                  hours_billed: 720,
                  total_amount: 5,
                  price_per_gb_hour: 0.000138,
                  billing_period_start: "2026-10-01T00:00:00Z",
                  billing_period_end: "2026-10-31T23:59:59Z",
                  status: "billed",
                  created_at: "2026-10-31T23:59:59Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/payram/webhook",
            description:
              "Public signed webhook for PayRam payment events (HMAC-SHA256 of the raw body in X-Payram-Signature, keyed with the project API key). Credits the wallet exactly once at actual received USD on FILLED / OVER_FILLED, or on CANCELLED with partial funds. Responds 2xx for any validly signed delivery.",
            auth: false,
            body: {
              reference_id: "c80f5363-0397-4761-aa1a-3155c3a21470",
              invoice_id: "9f0d1b2c-1111-4222-8333-444455556666",
              status: "FILLED",
              amount: "100",
              currency: "USDC",
              filled_amount_in_usd: "100",
            },
            response: { received: true },
          },
          {
            method: "GET",
            path: "/wallet/balance",
            description:
              "Return the user's wallet balance used to provision VPS resources.",
            auth: true,
            
            params: {}, response: {
              balance: 245.67,
              currency: "USD",
              updatedAt: "2026-10-26T15:00:00Z",
            },
          },
          {
            method: "GET",
            path: "/wallet/transactions",
            description:
              "Paginated wallet ledger containing credits, debits, and running balance adjustments.",
            auth: true,
            params: { limit: 20, offset: 0 },
            response: {
              transactions: [
                {
                  id: "txn_001",
                  type: "credit",
                  amount: 100,
                  currency: "USD",
                  description: "Crypto wallet top-up via PayRam (USDC)",
                  balanceBefore: 145.67,
                  balanceAfter: 245.67,
                  createdAt: "2026-10-26T14:55:00Z",
                },
              ],
              pagination: { hasMore: false },
            },
          },
          {
            method: "GET",
            path: "/history",
            description:
              "Historical payment events across all providers (crypto via PayRam).",
            auth: true,
            params: { limit: 20, status: "completed" },
            response: {
              payments: [
                {
                  id: "pay_001",
                  amount: 100,
                  currency: "USD",
                  description: "Wallet top-up",
                  status: "completed",
                  provider: "payram",
                  providerPaymentId: "c80f5363-0397-4761-aa1a-3155c3a21470",
                  createdAt: "2026-10-26T14:54:00Z",
                  updatedAt: "2026-10-26T14:55:00Z",
                },
              ],
              pagination: { hasMore: false },
            },
          },
          {
            method: "GET",
            path: "/transactions/:id",
            description:
              "Detailed view of a single payment transaction used by the transaction drawer.",
            auth: true,
            
            params: {}, response: {
              transaction: {
                id: "txn_001",
                amount: 100,
                currency: "USD",
                description: "Wallet top-up",
                status: "completed",
                provider: "payram",
                paymentMethod: "payram",
                providerPaymentId: "c80f5363-0397-4761-aa1a-3155c3a21470",
                type: "credit",
                balanceBefore: 145.67,
                balanceAfter: 245.67,
                createdAt: "2026-10-26T14:54:00Z",
                updatedAt: "2026-10-26T14:55:00Z",
              },
            },
          },
          {
            method: "POST",
            path: "/refund",
            description:
              "Deprecated: self-service payouts are permanently disabled (403). Use admin refunds / manual wallet adjustments.",
            auth: true,
            body: {
              email: "customer@example.com",
              amount: 25.0,
              currency: "USD",
              reason: "Service credit",
            },
            response: {
              success: true,
              paymentId: "PAYOUT-001",
            },
          },
          {
            method: "GET",
            path: "/billing/summary",
            description:
              "Aggregated spend metrics displayed on the billing overview cards.",
            auth: true,
            
            params: {}, response: {
              success: true,
              summary: {
                totalSpentThisMonth: 320.5,
                totalSpentAllTime: 1480.25,
                activeVPSCount: 6,
                monthlyEstimate: 340.0,
              },
            },
          },
        ],
      },
      {
        title: "Invoices & Financial Records",
        base: `${apiBase}/invoices`,
        description:
          "Invoice generation, viewing, and download.",
        icon: <Code2 className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "List invoices for the user with pagination information.",
            auth: true,
            
            
            
            
            
            
            params: { limit: 50, offset: 0 },
            response: {
              invoices: [
                {
                  id: "inv_001",
                  invoiceNumber: "INV-2026-001",
                  totalAmount: 120.5,
                  currency: "USD",
                  createdAt: "2026-10-01T00:00:00Z",
                },
              ],
              pagination: { hasMore: false },
            },
          },
          {
            method: "GET",
            path: "/:id",
            description:
              "Retrieve a single invoice record for detailed display.",
            auth: true,
            
            
            params: {}, response: {
              invoice: {
                id: "inv_001",
                invoiceNumber: "INV-2026-001",
                totalAmount: 120.5,
                currency: "USD",
                createdAt: "2026-10-01T00:00:00Z",
                lineItems: [
                  {
                    description: "VPS usage",
                    quantity: 720,
                    unitPrice: 0.12,
                    amount: 86.4,
                  },
                ],
              },
            },
          },
          {
            method: "GET",
            path: "/:id/download",
            description:
              "Download the generated PDF for an invoice (requires authenticated fetch).",
            auth: true,
            
            params: {}, response: {
              contentType: "application/pdf",
              body: "<binary stream>",
            },
          },
          {
            method: "POST",
            path: "/from-transaction/:transactionId",
            description:
              "Generate an invoice artifact from a historical payment transaction.",
            auth: true,
            
            body: {}, response: {
              success: true,
              invoiceId: "inv_001",
              invoiceNumber: "INV-2026-001",
            },
          },
          {
            method: "POST",
            path: "/from-transactions",
            description:
              "Create invoice from multiple payment transactions.",
            auth: true,
            body: {
              transactionIds: ["txn_001", "txn_002"],
            },
            response: {
              success: true,
              invoiceId: "inv_002",
            },
          },
          {
            method: "POST",
            path: "/from-billing-cycles",
            description:
              "Create invoice from VPS billing cycles with itemized backup costs.",
            auth: true,
            body: { startDate: "2026-10-01", endDate: "2026-10-31" },
            params: { startDate: "2026-10-01", endDate: "2026-10-31" },
            response: {
              success: true,
              invoiceId: "inv_003",
            },
          },
          {
            method: "POST",
            path: "/from-hosting-cycles",
            description:
              "Create an invoice from paid hosting billing cycles in a period. Requires billing_manage.",
            auth: true,
            body: { subscriptionId: "host_001", startDate: "2026-10-01T00:00:00Z", endDate: "2026-10-31T23:59:59Z" },
            response: {
              success: true,
              invoiceId: "inv_004",
              invoiceNumber: "INV-HOST-1730000000000",
              itemCount: 1,
              total: 9.99,
            },
          },
        ],
      },
      {
        title: "VPS Provisioning & Lifecycle",
        base: `${apiBase}/vps`,
        description:
          "VPS instance management, power control, backups, and configuration.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "List VPS instances for the authenticated user with live metrics where available.",
            auth: true,
            params: {},
            response: {
              instances: [
                {
                  id: "vps_001",
                  provider_instance_id: "123456",
                  label: "production-web-1",
                  status: "running",
                  ip_address: "203.0.113.12",
                  configuration: {
                    type: "g6-standard-2",
                    region: "us-east",
                    image: "ubuntu-24-04",
                  },
                  plan_specs: {
                    vcpus: 2,
                    memory: 4096,
                    disk: 81920,
                    transfer: 4000,
                  },
                  plan_pricing: { hourly: 0.027, monthly: 20 },
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/",
            description:
              "Provision a new VPS instance with the configured cloud provider.",
            auth: true,
            body: {
              label: "production-web-1",
              provider_id: "provider_001",
              provider_type: "cloud",
              type: "g6-standard-2",
              region: "us-east",
              image: "SkyPanelV2/linode/ubuntu22.04",
              rootPassword: "Sup3rSecure!",
              sshKeys: ["123"],
              backups: true,
              privateIP: false,
            },
            response: {
              instance: {
                id: "vps_001",
                status: "provisioning",
                label: "production-web-1",
              },
            },
          },
          {
            method: "GET",
            path: "/:id",
            description:
              "Fetch an enriched detail view including metrics, networking, backups, and provider metadata.",
            auth: true,
            params: {},
            response: {
              instance: {
                id: "vps_001",
                label: "production-web-1",
                status: "running",
                ipAddress: "203.0.113.12",
                region: "us-east",
                plan: {
                  id: "g6-standard-2",
                  pricing: { hourly: 0.027, monthly: 20 },
                  specs: {
                    vcpus: 2,
                    memory: 4096,
                    disk: 81920,
                    transfer: 4000,
                  },
                },
                metrics: {
                  cpu: { summary: { average: 18.3, peak: 72.5, last: 21.9 } },
                  network: {
                    inbound: {
                      summary: {
                        average: 1200000,
                        peak: 8200000,
                        last: 1500000,
                      },
                    },
                    outbound: {
                      summary: {
                        average: 950000,
                        peak: 6500000,
                        last: 1100000,
                      },
                    },
                  },
                },
              },
            },
          },
          {
            method: "POST",
            path: "/:id/boot",
            description: "Power on a stopped VPS instance.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "VPS boot initiated",
            },
          },
          {
            method: "POST",
            path: "/:id/shutdown",
            description: "Gracefully shut down a running VPS instance.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "VPS shutdown initiated",
            },
          },
          {
            method: "POST",
            path: "/:id/reboot",
            description: "Reboot a VPS instance.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "VPS reboot initiated",
            },
          },
          {
            method: "POST",
            path: "/:id/rebuild",
            description:
              "Reinstall a VPS using a platform OS template id (`{CompanyBrandName}/*`) and a new root password.",
            auth: true,
            body: {
              image: "SkyPanelV2/linode/ubuntu22.04",
              rootPassword: "Sup3rSecure!",
              sshKeys: ["123"],
              booted: true,
            },
            response: {
              status: "rebuilding",
              image: "SkyPanelV2/linode/ubuntu22.04",
              providerName: "Cloud Provider",
            },
          },
          {
            method: "DELETE",
            path: "/:id",
            description:
              "Delete a VPS instance (requires password confirmation).",
            auth: true,
            
            body: {
              password: "Sup3rSecure!",
            },
            response: {
              success: true,
              message: "VPS deletion initiated",
            },
          },
          {
            method: "GET",
            path: "/:id/notes",
            description: "Get notes/description for a VPS instance.",
            
            params: {}, auth: true,
            response: {
              notes: "Production web server",
            },
          },
          {
            method: "PUT",
            path: "/:id/notes",
            description: "Update notes/description for a VPS instance.",
            auth: true,
            body: {
              notes: "Updated server description",
            },
            response: {
              success: true,
              notes: "Updated server description",
              message: "Notes updated successfully",
            },
          },
          {
            method: "GET",
            path: "/uptime-summary",
            description:
              "Get VPS uptime summary for billing calculations.",
            auth: true,
            
            params: {}, response: {
              success: true,
              data: {
                totalActiveHours: 985.4,
                totalEstimatedCost: 265.42,
                vpsInstances: [
                  {
                    id: "vps_001",
                    label: "production-web-1",
                    estimatedCost: 9.62,
                  },
                ],
              },
            },
          },
          {
            method: "PUT",
            path: "/:id/hostname",
            description:
              "Update the VPS hostname/label used for reverse DNS and UI display.",
            auth: true,
            body: { hostname: "new-hostname" },
            response: {
              success: true,
              message: "Hostname updated successfully",
            },
          },
          {
            method: "POST",
            path: "/:id/backups/enable",
            description:
              "Enable provider-managed backups for the VPS instance.",
            auth: true,
            
            body: {}, response: {
              success: true,
              message: "Backups enabled",
            },
          },
          {
            method: "POST",
            path: "/:id/backups/disable",
            description: "Disable recurring backups on the VPS instance.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "Backups disabled",
            },
          },
          {
            method: "POST",
            path: "/:id/backups/snapshot",
            description: "Request an on-demand snapshot backup.",
            auth: true,
            body: { label: "Before maintenance" },
            response: {
              success: true,
              message: "Snapshot requested",
            },
          },
          {
            method: "POST",
            path: "/:id/backups/schedule",
            description: "Update the provider backup schedule (day/window).",
            auth: true,
            body: { day: "Sunday", window: "W2" },
            response: {
              success: true,
              message: "Backup schedule updated",
            },
          },
          {
            method: "POST",
            path: "/:id/backups/:backupId/restore",
            description:
              "Restore a specific automatic or snapshot backup to the instance.",
            auth: true,
            body: { overwrite: true },
            response: {
              success: true,
              message: "Backup restore initiated",
            },
          },
          {
            method: "POST",
            path: "/:id/firewalls/attach",
            description: "Attach a firewall profile to the VPS instance.",
            auth: true,
            body: { firewallId: "fw_123" },
            response: {
              success: true,
              message: "Firewall attached",
            },
          },
          {
            method: "POST",
            path: "/:id/firewalls/detach",
            description: "Detach the firewall profile from the VPS instance.",
            auth: true,
            body: { firewallId: "fw_123" },
            response: {
              success: true,
              message: "Firewall detached",
            },
          },
          {
            method: "PUT",
            path: "/:id/watchdog",
            description: "Enable or disable the Shutdown Watchdog (Lassie) for automatic VPS restart on crash.",
            auth: true,
            body: { watchdog_enabled: true },
            response: {
              success: true,
              watchdog_enabled: true,
              message: "Shutdown Watchdog enabled successfully",
            },
          },
          {
            method: "POST",
            path: "/:id/ssh/connect",
            description:
              "Open a browser-based SSH session to the VPS. Returns a sessionId used for subsequent input/resize/stream calls.",
            auth: true,
            body: { rows: 30, cols: 120 },
            response: { sessionId: "sess_abc123", status: "connected" },
          },
          {
            method: "GET",
            path: "/:id/ssh/:sessionId/stream",
            description:
              "Server-Sent Events stream of terminal output for an SSH session. Emits { type: 'connected' }, { type: 'output', data }, and { type: 'close' }; sends a heartbeat comment every 15s.",
            auth: true,
            params: {},
            response: {
              eventStream: true,
              examples: [
                'data: {"type":"connected"}',
                'data: {"type":"output","data":"$ "}',
                'data: {"type":"close","message":"Shell closed"}',
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/ssh/:sessionId/input",
            description:
              "Send input (type:'input', data:string) or a keepalive (type:'ping') to an open SSH session.",
            auth: true,
            body: { type: "input", data: "ls -la\r" },
            response: { ok: true },
          },
          {
            method: "POST",
            path: "/:id/ssh/:sessionId/resize",
            description: "Resize the remote terminal for a session. rows clamped 1-200, cols clamped 1-500.",
            auth: true,
            body: { rows: 40, cols: 160 },
            response: { ok: true },
          },
          {
            method: "POST",
            path: "/:id/ssh/:sessionId/disconnect",
            description: "Close an SSH session and free the underlying shell.",
            auth: true,
            body: {},
            response: { ok: true },
          },
        ],
      },
      {
        title: "VPS Catalog & Integrations",
        base: `${apiBase}/vps`,
        description:
          "Available plans, images, regions, and provider configurations.",
        icon: <Zap className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/providers",
            description:
              "List configured cloud providers available to the tenant.",
            auth: true,
            
            
            
            params: {}, response: {
              providers: [{ id: "provider_001", name: "Primary Provider", type: "cloud" }],
            },
          },
          {
            method: "GET",
            path: "/providers/:providerId/regions",
            description:
              "Fetch regions for a specific provider, merged across admin-configured accounts.",
            auth: true,
            
            params: {}, response: {
              regions: [
                { id: "us-east", label: "Newark, NJ", country: "US" },
                { id: "eu-west", label: "Frankfurt", country: "DE" },
              ],
            },
          },
          {
            method: "GET",
            path: "/plans",
            description:
              "List VPS plans (CPU, RAM, disk, transfer, pricing) used on the create VPS screen.",
            auth: true,
            
            
            params: {}, response: {
              plans: [
                {
                  id: "g6-standard-2",
                  label: "Shared 2GB",
                  disk: 81920,
                  memory: 4096,
                  vcpus: 2,
                  transfer: 4000,
                  price: { hourly: 0.027, monthly: 20 },
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/images",
            description:
              "Available base operating system templates exposed through the platform catalog.",
            auth: true,
            params: { provider_id: "provider_001" },
            response: {
              images: [
                { id: "SkyPanelV2/linode/ubuntu22.04", label: "Ubuntu 24.04 LTS" },
                { id: "SkyPanelV2/linode/debian12", label: "Debian 12" },
              ],
            },
          },
          {
            method: "GET",
            path: "/stackscripts",
            description: "Admin curated StackScripts (when `configured=true`).",
            auth: true,
            params: { configured: true },
            response: {
              stackscripts: [
                {
                  id: 12345,
                  label: "SkyPanel StackScript",
                  user_defined_fields: [
                    { name: "db_password", label: "Database Password" },
                  ],
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/providers/:providerId/ssh-keys",
            description:
              "Provider SSH keys available to the authenticated organization.",
            auth: true,
            params: { providerId: "provider_001" },
            response: {
              ssh_keys: [
                {
                  id: 2001,
                  label: "shared-key",
                  ssh_key: "ssh-ed25519 AAAA...",
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/apps",
            description: "Get available One-Click Apps for VPS deployment.",
            
            params: {}, auth: true,
            response: {
              apps: [
                { id: "wordpress", name: "WordPress", description: "Popular CMS" },
                { id: "lamp", name: "LAMP", description: "Linux Apache MySQL PHP" },
              ],
            },
          },
          {
            method: "GET",
            path: "/providers/:providerId/plans/:regionId",
            description: "Get available VPS plans for a specific provider and region combination.",
            
            params: {}, auth: true,
            response: {
              plans: [
                { id: "g6-standard-1", label: "Nanode 1GB", available: true },
              ],
            },
          },
        ],
      },
      {
        title: "VPS Networking",
        base: `${apiBase}/vps`,
        description:
          "Network configuration and reverse DNS management.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/networking/config",
            description:
              "Return platform-wide networking defaults such as the base rDNS domain.",
            auth: true,
            
            params: {}, response: {
              config: {
                rdns_base_domain: "example.sky.network",
              },
            },
          },
          {
            method: "POST",
            path: "/:id/networking/rdns",
            description:
              "Create or update reverse DNS records for IPv4/IPv6 addresses on the instance.",
            auth: true,
            body: {
              address: "203.0.113.12",
              rdns: "host1.example.sky.network",
            },
            response: {
              success: true,
              message: "rDNS updated",
            },
          },
          {
            method: "GET",
            path: "/:id/networking/ipv6-rdns-records",
            description: "List custom IPv6 rDNS records for addresses within the VPS's assigned IPv6 prefix ranges.",
            auth: true,
            params: {},
            response: {
              records: [
                { address: "2400:1111::1", rdns: "v6.example.sky.network" },
              ],
            },
          },
        ],
      },
      {
        title: "Organization SSH Keys",
        base: `${apiBase}/ssh-keys`,
        description:
          "Organization-scoped SSH key management for VPS access.",
        icon: <Lock className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "List SSH keys registered for the authenticated organization.",
            auth: true,
            params: {},
            response: {
              keys: [
                {
                  id: "ssh_001",
                  name: "Work Laptop",
                  public_key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA...",
                  fingerprint: "SHA256:abcd...",
                  created_at: "2026-10-20T08:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/",
            description: "Create a new SSH key entry for the authenticated organization.",
            auth: true,
            body: {
              name: "Work Laptop",
              publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA...",
            },
            response: {
              success: true,
              key: {
                id: "ssh_002",
                name: "Work Laptop",
                fingerprint: "SHA256:abcd...",
              },
            },
          },
          {
            method: "DELETE",
            path: "/:keyId",
            description: "Remove an SSH key from the authenticated organization.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "SSH key 'Work Laptop' deleted successfully",
              description: "Key removed from local database and all connected providers",
              partialSuccess: false,
            },
          },
        ],
      },
      {
        title: "Egress & Network Billing",
        base: `${apiBase}/egress`,
        description:
          "Prepaid network transfer credits, usage tracking, and hourly billing enforcement.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/credits",
            description:
              "Get current egress credit balance for the user's organization, including provenance-based maxRefundableUsd (unconsumed purchased GB only; admin-granted credits are not refundable as USD).",
            params: {},
            auth: true,
            response: {
              success: true,
              data: {
                creditsGb: 374.5,
                warning: false,
                refundRateUsdPerGb: 0.005,
                maxRefundableUsd: 1.25,
              },
            },
          },
          {
            method: "GET",
            path: "/credits/history",
            description: "Get purchase history for egress credits.",
            
            params: {}, auth: true,
            response: {
              history: [
                {
                  id: "purchase_001",
                  amount: 1000,
                  price: 80,
                  purchasedAt: "2026-10-01T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/credits/packs",
            description: "Get available egress credit packs for purchase.",
            
            params: {}, auth: true,
            response: {
              packs: [
                { id: "pack_100gb", name: "100GB", amount: 100, price: 10 },
                { id: "pack_1tb", name: "1TB", amount: 1000, price: 80 },
                { id: "pack_5tb", name: "5TB", amount: 5000, price: 350 },
                { id: "pack_10tb", name: "10TB", amount: 10000, price: 600 },
              ],
            },
          },
          // REMOVED: POST /credits/purchase (PayPal-funded egress purchase).
          // Egress packs are wallet-funded only — top up with crypto on
          // /billing, then use POST /credits/purchase/wallet.
          // NOTE: POST /credits/purchase/complete has been removed
          // Use POST /api/organizations/:id/egress/credits/purchase/wallet instead
          {
            method: "GET",
            path: "/credits/wallet-balance",
            description: "Get wallet balance available for egress credit purchase.",

            params: {}, auth: true,
            response: {
              balance: 245.67,
              currency: "USD",
              canPurchase: true,
            },
          },
          {
            method: "POST",
            path: "/credits/purchase/wallet",
            description: "Purchase egress credits using wallet balance (funded via crypto top-ups).",
            auth: true,
            body: {
              packId: "pack_1tb",
            },
            response: {
              success: true,
              credits: {
                balance: 1374.5,
                added: 1000,
              },
              transaction: {
                id: "txn_001",
                amount: 80,
                type: "debit",
                description: "Egress credit purchase: 1TB pack",
              },
            },
          },
          {
            method: "POST",
            path: "/credits/refund/wallet",
            description:
              "Refund unconsumed purchased egress credits to the main wallet. Cap is min(balance, purchased − refunded − hourly-consumed) × purchase-time rate; admin_add grants never increase refundable USD. Requires billing_manage; organizationId must match the caller's org. Rejects when amount exceeds maxRefundableUsd from GET /credits.",
            auth: true,
            body: { organizationId: "org_001", amount: 0.5 },
            response: {
              success: true,
              message: "Egress credits refunded to main wallet",
              data: {
                newBalance: 274.5,
                newMainBalance: 295.67,
                walletCredited: 0.5,
                creditsDeductedGb: 100,
                refundRateUsdPerGb: 0.005,
              },
            },
          },
          {
            method: "GET",
            path: "/usage/:vpsId",
            description: "Get hourly egress usage readings for a specific VPS.",
            
            params: {}, auth: true,
            response: {
              readings: [
                {
                  vpsId: "vps_001",
                  timestamp: "2026-10-26T14:00:00Z",
                  inboundBytes: 1024000,
                  outboundBytes: 512000,
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/usage/:vpsId/summary",
            description: "Get summarized egress usage for a VPS (totals, averages).",
            params: {}, auth: true,
            response: {
              summary: {
                vpsId: "vps_001",
                totalInbound: 102400000,
                totalOutbound: 51200000,
                periodStart: "2026-10-01T00:00:00Z",
                periodEnd: "2026-10-26T23:59:59Z",
              },
            },
          },
        ],
      },
      {
        title: "Organizations",
        base: `${apiBase}/organizations`,
        description:
          "Organization management, members, roles, invitations, and egress credits.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "List organizations the authenticated user belongs to.",
            auth: true,
            params: { page: 1, limit: 12 },
            response: {
              organizations: [
                {
                  id: "org_001",
                  name: "Acme Corp",
                  slug: "acme-corp",
                  member_role: "owner",
                  joined_at: "2026-01-01T00:00:00Z",
                  stats: {
                    vps_count: 3,
                    ticket_count: 2,
                    ssh_key_count: 5,
                    hosting_count: 2,
                    member_count: 4,
                  },
                },
              ],
              pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
            },
          },
          {
            method: "GET",
            path: "/all",
            description: "List all organizations (admin/super-admin only).",
            
            params: {}, auth: true,
            response: {
              organizations: [
                {
                  id: "org_001",
                  name: "Acme Corp",
                  memberCount: 5,
                  createdAt: "2026-01-01T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "PUT",
            path: "/:id",
            description: "Update organization details (name, settings).",
            auth: true,
            body: {
              name: "Acme Corp Updated",
            },
            response: {
              success: true,
              organization: {
                id: "org_001",
                name: "Acme Corp Updated",
              },
            },
          },
          {
            method: "GET",
            path: "/:id/members",
            description: "List members of an organization.",
            
            params: {}, auth: true,
            response: {
              members: [
                {
                  userId: "user_123",
                  email: "admin@example.com",
                  role: "owner",
                  joinedAt: "2026-01-01T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/members",
            description: "Add a user directly to an organization.",
            auth: true,
            body: {
              userId: "user_456",
              role: "member",
            },
            response: {
              success: true,
              member: {
                userId: "user_456",
                role: "member",
              },
            },
          },
          {
            method: "DELETE",
            path: "/:id/members/:userId",
            description: "Remove a member from an organization.",

            body: {}, auth: true,
            response: {
              message: "Member removed",
            },
          },
          {
            method: "PUT",
            path: "/:id/members/:userId",
            description: "Update a member's role in an organization.",

            auth: true,
            body: {
              role: "admin",
            },
            response: {
              message: "Member role updated",
            },
          },
          {
            method: "POST",
            path: "/:id/members/invite",
            description: "Invite a user to join an organization via email.",
            auth: true,
            body: {
              email: "newuser@example.com",
              role: "member",
            },
            response: {
              success: true,
              invitation: {
                id: "inv_001",
                email: "newuser@example.com",
                role: "member",
                token: "inv_token_abc123",
              },
            },
          },
          {
            method: "GET",
            path: "/:id/invitations",
            description: "List pending invitations for an organization.",
            
            params: {}, auth: true,
            response: {
              invitations: [
                {
                  id: "inv_001",
                  email: "pending@example.com",
                  role: "member",
                  expiresAt: "2026-10-30T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/:id/roles",
            description: "List available roles for an organization.",
            
            params: {}, auth: true,
            response: {
              roles: [
                { id: "owner", name: "Owner", permissions: ["*"] },
                { id: "admin", name: "Admin", permissions: ["vps.*", "billing.view"] },
                { id: "member", name: "Member", permissions: ["vps.view", "vps.create"] },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/roles",
            description: "Create a custom role for an organization.",
            auth: true,
            body: {
              name: "Billing Manager",
              permissions: ["billing.view", "billing.manage"],
            },
            response: {
              success: true,
              role: {
                id: "role_custom_001",
                name: "Billing Manager",
                permissions: ["billing.view", "billing.manage"],
              },
            },
          },
          {
            method: "PUT",
            path: "/:id/roles/:roleId",
            description: "Update a custom organization's role.",
            auth: true,
            body: {
              name: "Billing Manager",
              permissions: ["billing.view", "billing.manage", "billing.refund"],
            },
            response: {
              id: "role_001",
              organization_id: "org_001",
              name: "Billing Manager",
              permissions: ["billing.view", "billing.manage", "billing.refund"],
              is_system: false,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-10-25T10:00:00Z",
            },
          },
          {
            method: "DELETE",
            path: "/:id/roles/:roleId",
            description: "Delete a custom organization role.",
            
            body: {}, auth: true,
            response: {
              message: "Role deleted successfully",
            },
          },
          {
            method: "GET",
            path: "/resources",
            description: "Get aggregated resource usage across all organizations the user has access to.",
            
            params: {}, auth: true,
            response: {
              resources: [
                {
                  organization_id: "org_001",
                  organization_name: "Acme Corp",
                  vps_instances: [{ id: "vps_001", label: "web-01", status: "running" }],
                  ssh_keys: [{ id: "key_001", name: "Deploy key", fingerprint: "SHA256:..." }],
                  tickets: [{ id: "ticket_001", subject: "Need help", status: "open" }],
                  hosting_subscriptions: [
                    {
                      id: "host_001",
                      domain: "example.com",
                      status: "active",
                      plan_name: "Starter Hosting",
                      next_billing_at: "2026-11-26T00:00:00Z",
                    },
                  ],
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/invitations/:token",
            description: "Get details of a pending invitation by token.",
            
            params: {}, auth: true,
            response: {
              invitation: {
                id: "inv_001",
                organizationName: "Acme Corp",
                role: "member",
                expiresAt: "2026-10-30T00:00:00Z",
              },
            },
          },
          {
            method: "POST",
            path: "/invitations/:token/accept",
            description: "Accept an organization invitation.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "Invitation accepted",
            },
          },
          {
            method: "POST",
            path: "/invitations/:token/decline",
            description: "Decline an organization invitation.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "Invitation declined",
            },
          },
          {
            method: "DELETE",
            path: "/invitations/:id",
            description: "Cancel a pending invitation.",
            
            body: {}, auth: true,
            response: {
              message: "Invitation cancelled successfully",
            },
          },
          {
            method: "GET",
            path: "/:id/egress",
            description: "Get egress data for an organization.",
            
            params: {}, auth: true,
            response: {
              egress: {
                totalUsed: 125.5,
                unit: "GB",
              },
            },
          },
          {
            method: "GET",
            path: "/:id/egress/credits",
            description: "Get egress credit balance for an organization.",
            
            params: {}, auth: true,
            response: {
              credits: {
                balance: 500,
                used: 125.5,
                remaining: 374.5,
                unit: "GB",
              },
            },
          },
          {
            method: "GET",
            path: "/:id/egress/credits/packs",
            description: "Get available egress credit packs for purchase.",
            
            params: {}, auth: true,
            response: {
              packs: [
                { id: "pack_100gb", name: "100GB", amount: 100, price: 10 },
                { id: "pack_1tb", name: "1TB", amount: 1000, price: 80 },
              ],
            },
          },
          // REMOVED: POST /:id/egress/credits/purchase and /purchase/complete
          // (PayPal-funded egress purchases). Egress packs are wallet-funded
          // only now — top up with crypto on /billing, then use
          // POST /api/egress/credits/purchase/wallet.
          {
            method: "GET",
            path: "/:id/notes",
            description: "List all notes for an organization.",
            auth: true,
            params: {},
            response: {
              organization: { organizationId: "org_001", organizationName: "Acme Corp", canManage: true },
              notes: [
                {
                  id: "note_002",
                  scope: "organization",
                  title: "Infra notes",
                  content: "VPC configuration details",
                  createdAt: "2026-01-01T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/:id/notes",
            description: "Create a new organization note.",
            auth: true,
            body: { title: "Infra notes", content: "VPC configuration details" },
            response: {
              organization: { organizationId: "org_001", organizationName: "Acme Corp", canManage: true },
              note: { id: "note_002", scope: "organization", title: "Infra notes", content: "VPC configuration details" },
            },
          },
          {
            method: "GET",
            path: "/:id/notes/:noteId",
            description: "Get a specific organization note by ID.",
            auth: true,
            params: {},
            response: {
              organization: { organizationId: "org_001", organizationName: "Acme Corp", canManage: true },
              note: { id: "note_002", title: "Infra notes", content: "VPC configuration details" },
            },
          },
          {
            method: "PUT",
            path: "/:id/notes/:noteId",
            description: "Update an organization note.",
            auth: true,
            body: { title: "Updated title", content: "Updated content" },
            response: {
              organization: { organizationId: "org_001", organizationName: "Acme Corp", canManage: true },
              note: { id: "note_002", title: "Updated title", content: "Updated content" },
            },
          },
          {
            method: "DELETE",
            path: "/:id/notes/:noteId",
            description: "Delete an organization note.",
            auth: true,
            body: {},
            response: { success: true, message: "Note deleted" },
          },
        ],
      },
      {
        title: "Personal Notes",
        base: `${apiBase}/notes`,
        description: "Personal and organization-scoped notes for annotating your workspace.",
        icon: <FileText className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/personal",
            description: "List all personal notes for the authenticated user.",
            auth: true,
            params: {},
            response: {
              notes: [
                {
                  id: "note_001",
                  scope: "personal",
                  title: "Deploy notes",
                  content: "Remember to update env vars before deploy",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-01T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/personal",
            description: "Create a new personal note.",
            auth: true,
            body: { title: "Deploy notes", content: "Remember to update env vars" },
            response: {
              note: {
                id: "note_001",
                scope: "personal",
                title: "Deploy notes",
                content: "Remember to update env vars",
                createdAt: "2026-01-01T00:00:00Z",
              },
            },
          },
          {
            method: "GET",
            path: "/personal/:noteId",
            description: "Get a specific personal note by ID.",
            auth: true,
            params: {},
            response: {
              note: {
                id: "note_001",
                scope: "personal",
                title: "Deploy notes",
                content: "Remember to update env vars",
              },
            },
          },
          {
            method: "PUT",
            path: "/personal/:noteId",
            description: "Update a personal note.",
            auth: true,
            body: { title: "Updated title", content: "Updated content" },
            response: {
              note: {
                id: "note_001",
                scope: "personal",
                title: "Updated title",
                content: "Updated content",
                updatedAt: "2026-01-02T00:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/personal/:noteId",
            description: "Delete a personal note.",
            auth: true,
            body: {},
            response: { success: true, message: "Note deleted" },
          },
          {
            method: "GET",
            path: "/organizations",
            description: "List notes across all organizations the user belongs to. Optionally filter by a specific organizationId query parameter.",
            auth: true,
            params: { organizationId: "org_001" },
            response: {
              organizations: [
                { organizationId: "org_001", organizationName: "Acme Corp", canManage: true },
              ],
              notes: [
                {
                  id: "note_002",
                  scope: "organization",
                  organizationId: "org_001",
                  title: "Infra notes",
                  content: "VPC configuration details",
                },
              ],
            },
          },
        ],
      },
      {
        title: "Activity & Audit Log",
        base: `${apiBase}/activity`,
        description:
          "Activity logging, filtering, and CSV export.",
        icon: <Code2 className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "Fetch paginated activity events filtered by date, type, and status.",
            auth: true,
            params: { page: 1, status: "success" },
            response: {
              activities: [
                {
                  id: "act_001",
                  type: "vps",
                  message: "Provisioned production-web-1",
                  status: "success",
                  timestamp: "2026-10-25T08:00:00Z",
                },
              ],
              pagination: { page: 1, totalPages: 5 },
            },
          },
          {
            method: "GET",
            path: "/recent",
            description:
              "Return the latest activity entries for dashboard summaries (limit fixed to 10).",
            auth: true,
            params: { limit: 10 },
            response: {
              activities: [
                {
                  id: "act_001",
                  type: "billing",
                  message: "Wallet credited via crypto top-up",
                  status: "success",
                  timestamp: "2026-10-26T14:55:00Z",
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/export",
            description:
              "Export activity log as CSV.",
            auth: true,
            params: { format: "csv" },
            response: {
              contentType: "text/csv",
              body: "CSV data stream",
            },
          },
          {
            method: "GET",
            path: "/summary",
            description: "Get activity summary counts by type and status.",
            
            params: {}, auth: true,
            response: {
              summary: {
                total: 150,
                byType: { vps: 80, billing: 40, support: 30 },
                byStatus: { success: 140, error: 10 },
              },
            },
          },
        ],
      },
      {
        title: "Activities Feed",
        base: `${apiBase}/activities`,
        description:
          "User activity feed management with organization-scoped queries and bulk read operations.",
        icon: <Activity className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "Fetch paginated activity events filtered by organization membership.",
            auth: true,
            params: { limit: 50, offset: 0 },
            response: {
              activities: [
                {
                  id: "act_001",
                  type: "vps",
                  message: "VPS created",
                  organizationId: "org_001",
                  userId: "user_123",
                  status: "success",
                  createdAt: "2026-10-25T08:00:00Z",
                  isRead: false,
                },
              ],
              pagination: { hasMore: false },
            },
          },
          {
            method: "DELETE",
            path: "/:id",
            description: "Delete a specific activity item.",
            auth: true,
            body: {},
            response: {
              message: "Activity deleted",
            },
          },
          {
            method: "PUT",
            path: "/:id/read",
            description: "Mark a specific activity item as read.",
            
            body: {}, auth: true,
            response: {
              message: "Activity marked as read",
            },
          },
          {
            method: "GET",
            path: "/organization/:organizationId",
            description: "Fetch activities filtered by a specific organization.",
            auth: true,
            params: { organizationId: "org_123" },
            response: {
              activities: [
                {
                  id: "act_001",
                  type: "vps",
                  message: "VPS created",
                  organizationId: "org_123",
                  status: "success",
                  createdAt: "2026-10-25T08:00:00Z",
                },
              ],
            },
          },
          {
            method: "PUT",
            path: "/read-all",
            description: "Mark all activity items as read for the authenticated user.",
            
            body: {}, auth: true,
            response: {
              message: "All activities marked as read",
            },
          },
          {
            method: "GET",
            path: "/unread-count",
            description: "Get the count of unread activity items for the authenticated user.",
            
            
            params: {}, auth: true,
            response: {
              count: 5,
            },
          },
        ],
      },
      {
        title: "Support Tickets",
        base: `${apiBase}/support`,
        description:
          "Support ticket management and real-time updates.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/tickets",
            description:
              "List support tickets created by the authenticated organization.",
            auth: true,
            
            
            params: {}, response: {
              tickets: [
                {
                  id: "ticket_001",
                  subject: "Unable to reach SSH",
                  status: "open",
                  priority: "high",
                  category: "vps",
                  created_at: "2026-10-24T10:00:00Z",
                  updated_at: "2026-10-24T12:00:00Z",
                  has_staff_reply: true,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/tickets",
            description: "Create a new support ticket from the dashboard.",
            auth: true,
            body: {
              subject: "Unable to reach SSH",
              message: "Port 22 is timing out after provisioning.",
              priority: "high",
              category: "vps",
            },
            response: {
              ticket: {
                id: "ticket_002",
                subject: "Unable to reach SSH",
                status: "open",
              },
            },
          },
          {
            method: "GET",
            path: "/tickets/:id/replies",
            description:
              "Fetch threaded replies for a ticket when opening the detail drawer.",
            auth: true,
            
            
            params: {}, response: {
              replies: [
                {
                  id: "reply_001",
                  ticket_id: "ticket_001",
                  sender_type: "admin",
                  message: "We're investigating the networking configuration.",
                  created_at: "2026-10-24T11:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/tickets/:id/replies",
            description: "Submit a reply to an existing support ticket.",
            auth: true,
            body: {
              message: "Thanks! Issue resolved after reboot.",
            },
            response: {
              reply: {
                id: "reply_002",
                ticket_id: "ticket_001",
                message: "Thanks! Issue resolved after reboot.",
                created_at: "2026-10-24T12:30:00Z",
              },
            },
          },
          {
            method: "GET",
            path: "/tickets/:id/stream",
            description:
              "Server-sent event stream for live ticket updates; token is passed via query string.",
            auth: false,
            params: { token: "JWT_TOKEN" },
            response: {
              eventStream: true,
              examples: [
                'data: {"type":"ticket_message","ticket_id":"ticket_001","message_id":"reply_002","message":"New reply","is_staff_reply":true}',
                'data: {"type":"ticket_status_change","ticket_id":"ticket_001","new_status":"resolved"}',
              ],
            },
          },
          {
            method: "DELETE",
            path: "/tickets/:id",
            description: "Delete a support ticket (admin or owner only).",
            
            
            body: {}, auth: true,
            response: {
              message: "Ticket deleted successfully",
              ticket_id: "ticket_001",
            },
          },
          {
            method: "PUT",
            path: "/tickets/:id/assign",
            description: "Assign a support ticket to a staff member.",
            auth: true,
            body: { assignedTo: "admin@company.com" },
            response: {
              ticket: {
                id: "ticket_001",
                subject: "Unable to reach SSH",
                status: "open",
                priority: "high",
                assigned_to: "user_123",
                updated_at: "2026-10-24T12:00:00Z",
              },
            },
          },
          {
            method: "PUT",
            path: "/tickets/:id/priority",
            description: "Update the priority level of a support ticket.",
            auth: true,
            body: { priority: "high" },
            response: {
              ticket: {
                id: "ticket_001",
                subject: "Unable to reach SSH",
                status: "open",
                priority: "high",
                updated_at: "2026-10-24T12:00:00Z",
              },
            },
          },
          {
            method: "POST",
            path: "/tickets/:id/reopen-request",
            description:
              "Request to reopen a resolved or closed support ticket.",
            auth: true,
            body: { reason: "Issue has returned" },
            response: {
              success: true,
              message: "Reopen request submitted",
            },
          },
          {
            method: "PUT",
            path: "/tickets/:id/status",
            description: "Update the status of a support ticket.",
            auth: true,
            body: { status: "resolved" },
            response: {
              ticket: {
                id: "ticket_001",
                subject: "Unable to reach SSH",
                status: "resolved",
                priority: "high",
                updated_at: "2026-10-24T12:00:00Z",
              },
            },
          },
          {
            method: "PUT",
            path: "/tickets/:id/replies/:replyId",
            description: "Edit an existing reply on a ticket.",
            auth: true,
            body: { message: "Updated reply content" },
            response: {
              reply: {
                id: "reply_001",
                ticket_id: "ticket_001",
                message: "Updated reply content",
                created_at: "2026-10-24T11:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/tickets/:id/replies/:replyId",
            description: "Delete a reply from a ticket.",
            
            body: {}, auth: true,
            response: {
              message: "Reply deleted successfully",
              reply_id: "reply_001",
            },
          },
        ],
      },
      {
        title: "Notifications",
        base: `${apiBase}/notifications`,
        description:
          "Real-time notifications via SSE with read status management.",
        icon: <Zap className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "List all notifications for the authenticated user.",
            auth: true,
            params: { limit: 50, offset: 0 },
            response: {
              notifications: [
                {
                  id: "notif_001",
                  event_type: "vps.created",
                  message: "VPS production-web-1 provisioned successfully",
                  is_read: false,
                  created_at: "2026-10-26T14:55:00Z",
                },
              ],
              pagination: { hasMore: false },
            },
          },
          {
            method: "GET",
            path: "/unread",
            description:
              "Load the latest unread notifications for the dropdown.",
            auth: true,
            params: { limit: 20 },
            response: {
              notifications: [
                {
                  id: "notif_001",
                  event_type: "vps.created",
                  entity_type: "vps",
                  entity_id: "vps_001",
                  message: "VPS production-web-1 provisioned successfully",
                  status: "success",
                  created_at: "2026-10-26T14:55:00Z",
                  is_read: false,
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/unread-count",
            description:
              "Return the unread notification count used for the badge indicator.",
            auth: true,
            params: {},
            response: {
              count: 3,
            },
          },
          {
            method: "PATCH",
            path: "/:id/read",
            description: "Mark a notification as read after the user opens it.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "Notification marked as read",
            },
          },
          {
            method: "PATCH",
            path: "/read-all",
            description: "Mark every notification as read.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "3 notification(s) marked as read",
              count: 3,
            },
          },
          {
            method: "GET",
            path: "/stream",
            description:
              "Server-sent event stream delivering live notifications. Token supplied via query string.",
            auth: true,
            params: { token: "JWT_TOKEN" },
            response: {
              eventStream: true,
              examples: [
                'data: {"type":"notification","data":{"id":"notif_001","event_type":"vps.created","message":"VPS ready"}}',
              ],
            },
          },
        ],
      },
      {
        title: "Admin Platform Management",
        base: `${apiBase}/admin`,
        description:
          "Admin-only endpoints for user management, tickets, FAQs, and platform configuration.",
        icon: <Lock className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/webhooks/event-types",
            description:
              "List the Discord event types a webhook can subscribe to (raw event_type, label, and group).",
            auth: true,
            params: {},
            response: {
              eventTypes: [{ value: "auth.login", label: "User login", group: "Users" }],
            },
          },
          {
            method: "GET",
            path: "/webhooks",
            description:
              "List configured Discord webhooks. Webhook URLs are masked in the response and stored encrypted at rest.",
            auth: true,
            params: {},
            response: {
              webhooks: [
                {
                  id: "wh_001",
                  name: "#alerts",
                  webhookUrl: "https://discord.com/api/webhooks/1519/••••••••",
                  eventTypes: ["auth.login", "auth.register"],
                  enabled: true,
                  createdAt: "2026-06-24T00:00:00Z",
                  updatedAt: "2026-06-24T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/webhooks",
            description:
              "Create a Discord webhook. The URL is validated against discord.com/discordapp.com (inherent SSRF guard) and encrypted at rest.",
            auth: true,
            body: {
              name: "#alerts",
              webhookUrl: "https://discord.com/api/webhooks/1519/token",
              eventTypes: ["auth.login"],
              enabled: true,
            },
            response: {
              webhook: {
                id: "wh_001",
                name: "#alerts",
                webhookUrl: "https://discord.com/api/webhooks/1519/••••••••",
                eventTypes: ["auth.login"],
                enabled: true,
                createdAt: "2026-06-24T00:00:00Z",
                updatedAt: "2026-06-24T00:00:00Z",
              },
            },
          },
          {
            method: "PUT",
            path: "/webhooks/:id",
            description:
              "Update a webhook. Omit webhookUrl (or send it blank) to keep the current URL; all other fields are optional.",
            auth: true,
            body: {
              name: "#alerts-renamed",
              eventTypes: ["auth.login", "auth.register"],
              enabled: false,
            },
            response: {
              webhook: {
                id: "wh_001",
                name: "#alerts-renamed",
                webhookUrl: "https://discord.com/api/webhooks/1519/••••••••",
                eventTypes: ["auth.login", "auth.register"],
                enabled: false,
                createdAt: "2026-06-24T00:00:00Z",
                updatedAt: "2026-06-24T01:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/webhooks/:id",
            description: "Delete a Discord webhook permanently.",
            auth: true,
            body: {},
            response: { success: true, message: "Webhook deleted" },
          },
          {
            method: "POST",
            path: "/webhooks/:id/test",
            description:
              "Send a test embed directly to the webhook's Discord URL (bypasses the dispatcher cache).",
            auth: true,
            body: {},
            response: { success: true, status: 204 },
          },

          {
            method: "GET",
            path: "/users",
            description:
              "List users in the tenant including role, status, and MFA state.",
            auth: true,

            params: {}, response: {
              users: [
                {
                  id: "user_123",
                  email: "admin@example.com",
                  role: "owner",
                  status: "active",
                  mfaEnabled: true,
                  createdAt: "2026-01-05T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "PUT",
            path: "/users/:id",
            description:
              "Update a user's role or account status (used by the admin user editor).",
            auth: true,
            body: {
              role: "admin",
              status: "active",
            },
            response: {
              success: true,
              user: { id: "user_456", role: "admin", status: "active" },
            },
          },
          {
            method: "POST",
            path: "/users/:id/impersonate",
            description:
              "Start an impersonation session as the target user (admin only).",
            auth: true,
            
            body: {}, response: {
              success: true,
              token: "impersonation_jwt",
            },
          },
          {
            method: "POST",
            path: "/impersonation/exit",
            description:
              "End an active impersonation session and restore the admin's identity.",
            auth: true,
            
            body: {}, response: {
              adminToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
              admin: {
                id: "user_123",
                email: "admin@example.com",
                name: "Admin User",
                firstName: "Admin",
                lastName: "User",
                role: "admin",
                phone: "+1-555-555-0100",
                timezone: "America/New_York",
                preferences: {},
                twoFactorEnabled: true,
                organizationId: "org_001",
              },
              message: "Impersonation session ended successfully",
            },
          },
          {
            method: "GET",
            path: "/tickets",
            description:
              "Administrative view of all support tickets across the tenant.",
            auth: true,
            params: {},
            response: {
              tickets: [
                {
                  id: "ticket_001",
                  organization: "Example Corp",
                  subject: "Unable to reach SSH",
                  status: "open",
                  priority: "high",
                  created_at: "2026-10-24T10:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/tickets/:id/replies",
            description: "Post an admin reply to a customer ticket.",
            auth: true,
            body: { message: "Please reboot the VPS and confirm." },
            response: {
              reply: {
                id: "reply_admin_001",
                ticket_id: "ticket_001",
                message: "Please reboot the VPS and confirm.",
                created_at: "2026-10-24T11:30:00Z",
              },
            },
          },
          {
            method: "PATCH",
            path: "/tickets/:id/status",
            description:
              "Update a ticket's status (open, pending, resolved, closed).",
            auth: true,
            body: { status: "resolved" },
            response: {
              ticket: {
                id: "ticket_001",
                organization_id: "org_001",
                created_by: "user_123",
                subject: "Unable to reach SSH",
                message: "Port 22 is timing out",
                priority: "high",
                category: "vps",
                status: "resolved",
                vps_id: "vps_001",
                vps_label_snapshot: "web-server-01",
                vps_ip_snapshot: "192.168.1.100",
                created_at: "2026-10-24T10:00:00Z",
                updated_at: "2026-10-24T12:00:00Z",
                has_staff_reply: true,
              },
            },
          },
          {
            method: "DELETE",
            path: "/tickets/:id",
            description: "Delete a ticket (used for spam/cleanup).",
            auth: true,
            body: {},
            response: { message: "Ticket deleted" },
          },
          {
            method: "GET",
            path: "/faq/categories",
            description:
              "List FAQ categories surfaced on the public marketing site.",
            auth: true,
            
            params: {}, response: {
              categories: [
                {
                  id: "cat_general",
                  name: "General",
                  display_order: 1,
                  is_enabled: true,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/faq/categories",
            description: "Create a new FAQ category.",
            auth: true,
            body: { name: "Billing", description: "Invoices, refunds" },
            response: {
              category: {
                id: "cat_billing",
                name: "Billing",
                display_order: 2,
                is_enabled: true,
              },
            },
          },
          {
            method: "PUT",
            path: "/faq/categories/:id",
            description: "Update category metadata.",
            auth: true,
            body: {
              name: "Billing",
              description: "Invoices, refunds",
              is_enabled: true,
            },
            response: {
              category: {
                id: "cat_billing",
                name: "Billing",
                is_enabled: true,
              },
            },
          },
          {
            method: "DELETE",
            path: "/faq/categories/:id",
            description: "Remove a category (questions must be moved first).",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "POST",
            path: "/faq/categories/reorder",
            description: "Persist drag-and-drop ordering of FAQ categories.",
            auth: true,
            body: { order: ["cat_general", "cat_billing"] },
            response: {
              message: "Categories reordered successfully",
            },
          },
          {
            method: "GET",
            path: "/faq/items",
            description: "List FAQ entries and their content.",
            
            params: {}, auth: true,
            response: {
              items: [
                {
                  id: "faq_001",
                  category_id: "cat_general",
                  question: `What is ${BRAND_NAME}?`,
                  answer: `${BRAND_NAME} manages VPS workloads across providers.`,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/faq/items",
            description: "Create a new FAQ item.",
            auth: true,
            body: {
              category_id: "cat_general",
              question: "How do I reset my password?",
              answer: "Use the Forgot Password link on the login page.",
            },
            response: {
              item: { id: "faq_002", question: "How do I reset my password?" },
            },
          },
          {
            method: "PUT",
            path: "/faq/items/:id",
            description: "Update an existing FAQ entry.",
            auth: true,
            body: {
              category_id: "cat_general",
              question: "How do I reset my password?",
              answer: "Click Forgot Password on the login page.",
            },
            response: {
              item: { id: "faq_002", question: "How do I reset my password?" },
            },
          },
          {
            method: "DELETE",
            path: "/faq/items/:id",
            description: "Delete an FAQ item.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "POST",
            path: "/faq/items/reorder",
            description: "Persist the order of FAQ items within a category.",
            auth: true,
            body: { order: ["faq_001", "faq_002"] },
            response: {
              message: "Items reordered successfully",
            },
          },
          {
            method: "GET",
            path: "/faq/updates",
            description:
              "Changelog/updates entries surfaced on marketing pages.",
            auth: true,
            
            params: {}, response: {
              updates: [
                {
                  id: "update_001",
                  title: "October platform update",
                  content: "Enhanced provider support",
                  display_order: 1,
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/faq/updates",
            description: "Create a changelog update.",
            auth: true,
            body: {
              title: "October platform update",
              content: "Enhanced provider support",
            },
            response: {
              update: { id: "update_001", title: "October platform update" },
            },
          },
          {
            method: "PUT",
            path: "/faq/updates/:id",
            description: "Edit a changelog update entry.",
            auth: true,
            body: {
              title: "October platform update",
              content: "Added provider integrations",
            },
            response: {
              update: { id: "update_001", title: "October platform update" },
            },
          },
          {
            method: "DELETE",
            path: "/faq/updates/:id",
            description: "Delete a changelog entry.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "POST",
            path: "/faq/updates/reorder",
            description: "Persist update ordering for marketing pages.",
            auth: true,
            body: { order: ["update_001", "update_002"] },
            response: {
              message: "Updates reordered successfully",
            },
          },
          {
            method: "GET",
            path: "/contact/categories",
            description:
              "List support contact categories (used on contact page).",
            auth: true,
            
            params: {}, response: {
              categories: [{ id: "sales", label: "Sales", is_enabled: true }],
            },
          },
          {
            method: "POST",
            path: "/contact/categories",
            description: "Create a support contact category.",
            auth: true,
            body: {
              label: "Sales",
              email: "sales@example.com",
              is_enabled: true,
            },
            response: {
              category: { id: "sales", label: "Sales", is_enabled: true },
            },
          },
          {
            method: "PUT",
            path: "/contact/categories/:id",
            description: "Update contact category metadata.",
            auth: true,
            body: {
              label: "Sales",
              email: "sales@example.com",
              is_enabled: true,
            },
            response: {
              category: { id: "sales", label: "Sales", is_enabled: true },
            },
          },
          {
            method: "DELETE",
            path: "/contact/categories/:id",
            description: "Delete a contact category.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "POST",
            path: "/contact/categories/reorder",
            description: "Reorder contact categories.",
            auth: true,
            body: { order: ["sales", "support"] },
            response: {
              categories: [
                {
                  id: "sales",
                  label: "Sales",
                  value: "sales",
                  display_order: 1,
                  is_active: true,
                  created_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-10-01T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/contact/methods",
            description:
              "Retrieve available contact methods (email, phone, chat).",
            auth: true,
            
            params: {}, response: {
              methods: {
                email: { is_enabled: true, address: "support@example.com" },
                phone: { is_enabled: false },
              },
            },
          },
          {
            method: "PUT",
            path: "/contact/methods/:method_type",
            description:
              "Update a specific contact method configuration (e.g. toggle live chat).",
            auth: true,
            body: { is_enabled: true, address: "support@example.com" },
            response: {
              method: { type: "email", is_enabled: true },
            },
          },
          {
            method: "GET",
            path: "/contact/methods/:method_type",
            description: "Get a specific contact method configuration.",
            
            params: {}, auth: true,
            response: {
              method: { type: "email", is_enabled: true, address: "support@example.com" },
            },
          },
          {
            method: "GET",
            path: "/providers",
            description:
              "List infrastructure providers configured in the admin panel.",
            auth: true,
            params: {},
            response: {
              providers: [{ id: "provider_001", name: "Primary Provider", type: "cloud" }],
            },
          },
          {
            method: "GET",
            path: "/providers/:id/regions",
            description:
              "Return provider regions with admin-specific metadata (availability, visibility).",
            auth: true,
            
            
            params: {}, response: {
              regions: [{ id: "us-east", label: "Newark, NJ", enabled: true }],
            },
          },
          {
            method: "GET",
            path: "/rate-limits/overrides",
            description: "List rate limit overrides applied to specific users.",
            
            params: {}, auth: true,
            response: {
              overrides: [{ userId: "user_123", window: 60, maxRequests: 120 }],
            },
          },
          {
            method: "POST",
            path: "/rate-limits/overrides",
            description: "Create or update a rate limit override for a user.",
            auth: true,
            body: { userId: "user_123", window: 60, maxRequests: 120 },
            response: {
              success: true,
              override: {
                id: "override_001",
                user_id: "user_123",
                max_requests: 120,
                window_ms: 60000,
                reason: "Customer support case",
                created_by: "admin_001",
                expires_at: null,
                created_at: "2026-10-25T10:00:00Z",
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/rate-limits/overrides/:userId",
            description: "Remove a rate limit override.",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "Rate limit override deleted",
            },
          },
          {
            method: "GET",
            path: "/platform/availability",
            description:
              "Return global maintenance mode / availability settings displayed on the status page.",
            auth: true,
            
            params: {}, response: {
              availability: {
                status: "operational",
                message: "All systems operational",
                updatedAt: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "PUT",
            path: "/platform/availability",
            description:
              "Update availability messaging for the hosted status page.",
            auth: true,
            body: {
              status: "maintenance",
              message: "Scheduled maintenance at 22:00 UTC",
            },
            response: {
              availability: [
                {
                  id: "avail_001",
                  day_of_week: "monday",
                  is_open: true,
                  hours_text: "9:00 AM - 6:00 PM EST",
                  display_order: 1,
                  created_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-10-25T10:00:00Z",
                },
              ],
              emergency_support_text: "support@example.com",
            },
          },
          {
            method: "GET",
            path: "/platform/region-labels",
            description: "Get custom display labels for provider regions (white-labeling).",
            
            params: {}, auth: true,
            response: {
              regionLabels: [
                { regionId: "us-east", label: "US East (Newark)", displayOrder: 1 },
                { regionId: "eu-west", label: "EU West (Frankfurt)", displayOrder: 2 },
              ],
            },
          },
          {
            method: "GET",
            path: "/platform/region-labels/:regionId",
            description: "Get the custom label for a specific region.",
            
            params: {}, auth: true,
            response: {
              regionLabel: {
                regionId: "us-east",
                label: "US East (Newark)",
                displayOrder: 1,
              },
            },
          },
          {
            method: "PUT",
            path: "/platform/region-labels/:regionId",
            description: "Update the display label for a specific region.",
            auth: true,
            body: { label: "US East Coast", displayOrder: 1 },
            response: {
              success: true,
              regionLabel: {
                regionId: "us-east",
                label: "US East Coast",
                displayOrder: 1,
              },
            },
          },
          {
            method: "DELETE",
            path: "/platform/region-labels/:regionId",
            description: "Remove a custom region label (reverts to default).",
            
            body: {}, auth: true,
            response: {
              success: true,
              message: "Region label removed",
            },
          },
          {
            method: "POST",
            path: "/platform/region-labels/bulk",
            description: "Bulk create or update region labels.",
            auth: true,
            body: {
              labels: [
                { regionId: "us-east", label: "US East", displayOrder: 1 },
                { regionId: "us-west", label: "US West", displayOrder: 2 },
              ],
            },
            response: {
              success: true,
              count: 2,
              regionLabels: [
                { regionId: "us-east", label: "US East", displayOrder: 1 },
                { regionId: "us-west", label: "US West", displayOrder: 2 },
              ],
            },
          },
          {
            method: "GET",
            path: "/theme",
            description:
              "Retrieve theming configuration (colors, logos) for the tenant.",
            auth: true,
            
            params: {}, response: {
              theme: {
                primary: "#2563eb",
                accent: "#9333ea",
                logoUrl: "https://cdn.example.com/logo.svg",
              },
            },
          },
          {
            method: "PUT",
            path: "/theme",
            description: "Update theming configuration.",
            auth: true,
            body: {
              primary: "#2563eb",
              accent: "#9333ea",
              logoUrl: "https://cdn.example.com/logo.svg",
            },
            response: {
              theme: {
                presetId: "custom",
                customPreset: {
                  primary: "#2563eb",
                  accent: "#9333ea",
                  logoUrl: "https://cdn.example.com/logo.svg",
                },
                updatedAt: "2026-10-25T10:00:00Z",
                updatedBy: "admin_001",
              },
            },
          },
          {
            method: "GET",
            path: "/billing/stats",
            description: "Get billing statistics across all organizations.",
            
            params: {}, auth: true,
            response: {
              stats: {
                totalRevenue: 45230.5,
                totalTransactions: 1234,
                averageTransaction: 36.65,
              },
            },
          },
          {
            method: "GET",
            path: "/billing/transactions",
            description: "List all billing transactions across the platform.",
            auth: true,
            params: {
              limit: 50,
              offset: 0,
              status: "completed",
              type: "credit",
              userId: "uuid",
            },
            response: {
              transactions: [
                {
                  id: "txn_001",
                  organizationId: "org_001",
                  amount: 100,
                  type: "credit",
                  description: "Wallet top-up",
                  createdAt: "2026-10-26T14:55:00Z",
                },
              ],
              pagination: { total: 1234, limit: 50, offset: 0 },
            },
          },
          {
            method: "POST",
            path: "/billing/transactions",
            description: "Create a manual billing transaction for an organization.",
            auth: true,
            body: {
              organizationId: "org_001",
              amount: 50,
              type: "credit",
              description: "Manual credit",
            },
            response: {
              success: true,
              transaction: { id: "txn_002" },
            },
          },
          {
            method: "POST",
            path: "/billing/transactions/:transactionId/invoice",
            description: "Generate an invoice from a billing transaction.",
            
            body: {}, auth: true,
            response: {
              success: true,
              invoiceId: "inv_001",
            },
          },
          {
            method: "GET",
            path: "/billing/users",
            description: "Get billing summary for all users.",
            auth: true,
            params: {
              limit: 20,
              offset: 0,
              search: "example",
              sort: "balance_desc",
            },
            response: {
              success: true,
              users: [
                {
                  id: "user_123",
                  name: "John Doe",
                  email: "john@example.com",
                  created_at: "2026-01-05T00:00:00Z",
                  organization_id: "org_001",
                  organization_name: "Acme Corp",
                  balance: 125.50,
                  currency: "USD",
                  active_services: 3,
                },
              ],
              pagination: { total: 150, limit: 20, offset: 0 },
            },
          },
          {
            method: "GET",
            path: "/billing/invoices",
            description: "List all invoices across the platform.",
            auth: true,
            params: {
              limit: 20,
              offset: 0,
              userId: "uuid",
            },
            response: {
              success: true,
              invoices: [
                {
                  id: "inv_001",
                  invoiceNumber: "INV-2026-001",
                  organizationId: "org_001",
                  totalAmount: 120.5,
                  currency: "USD",
                  status: "paid",
                  createdAt: "2026-10-01T00:00:00Z",
                },
              ],
              pagination: { total: 45, limit: 20, offset: 0 },
            },
          },
          {
            method: "GET",
            path: "/billing/invoices/:id",
            description: "Get details of a specific invoice.",
            
            params: {}, auth: true,
            response: {
              invoice: {
                id: "inv_001",
                invoiceNumber: "INV-2026-001",
                totalAmount: 120.5,
                lineItems: [{ description: "VPS usage", amount: 120.5 }],
              },
            },
          },
          {
            method: "GET",
            path: "/billing/invoices/:id/download",
            description: "Download invoice PDF.",
            
            params: {}, auth: true,
            response: {
              contentType: "application/pdf",
              body: "<binary stream>",
            },
          },
          {
            method: "GET",
            path: "/category-mappings",
            description: "List all VPS category mappings for white-labeling.",
            
            
            params: {}, auth: true,
            response: {
              categoryMappings: [
                { id: "cat_001", providerCategory: "Nanode 1GB", displayName: "Starter VPS", displayOrder: 1, isEnabled: true },
              ],
            },
          },
          {
            method: "POST",
            path: "/category-mappings",
            description: "Create a new category mapping.",
            auth: true,
            body: { providerCategory: "Nanode 1GB", displayName: "Starter VPS", displayOrder: 1 },
            response: { success: true, categoryMapping: { id: "cat_002" } },
          },
          {
            method: "GET",
            path: "/category-mappings/:id",
            description: "Get a specific category mapping.",
            
            params: {}, auth: true,
            response: { categoryMapping: { id: "cat_001", providerCategory: "Nanode 1GB", displayName: "Starter VPS" } },
          },
          {
            method: "PUT",
            path: "/category-mappings/:id",
            description: "Update a category mapping.",
            auth: true,
            body: { displayName: "Budget VPS", displayOrder: 2 },
            response: {
              mapping: {
                id: "cat_001",
                provider_id: "provider_001",
                original_category: "Nanode 1GB",
                custom_name: "Budget VPS",
                custom_description: "Affordable starter option",
                display_order: 2,
                enabled: true,
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/category-mappings/:id",
            description: "Delete a category mapping.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "GET",
            path: "/category-mappings/enabled",
            description: "List only enabled category mappings.",
            
            params: {}, auth: true,
            response: { categoryMappings: [{ id: "cat_001", displayName: "Starter VPS" }] },
          },
          {
            method: "POST",
            path: "/category-mappings/reorder",
            description: "Reorder category mappings.",
            auth: true,
            body: { order: ["cat_002", "cat_001"] },
            response: {
              mappings: [
                {
                  id: "cat_002",
                  provider_id: "provider_001",
                  original_category: "Nanode 1GB",
                  custom_name: "Budget VPS",
                  custom_description: null,
                  display_order: 1,
                  enabled: true,
                  created_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-10-25T10:00:00Z",
                },
              ],
            },
          },
          {
            method: "POST",
            path: "/category-mappings/sync",
            description: "Sync category mappings from provider.",
            
            body: {}, auth: true,
            response: { success: true, synced: 15 },
          },
          {
            method: "GET",
            path: "/email-templates",
            description: "List all email templates.",
            
            params: {}, auth: true,
            response: {
              templates: [{ name: "welcome", subject: `Welcome to ${BRAND_NAME}` }],
            },
          },
          {
            method: "GET",
            path: "/email-templates/:name",
            description: "Get a specific email template content.",
            
            params: {}, auth: true,
            response: {
              template: { name: "welcome", subject: `Welcome to ${BRAND_NAME}`, body: "<html>...</html>" },
            },
          },
          {
            method: "PUT",
            path: "/email-templates/:name",
            description: "Update an email template.",
            auth: true,
            body: { subject: `Welcome to ${BRAND_NAME}!`, body: "<html>updated...</html>" },
            response: {
              id: 1,
              name: "welcome",
              subject: `Welcome to ${BRAND_NAME}!`,
              html_body: "<html>updated...</html>",
              text_body: `Welcome to ${BRAND_NAME}!`,
              use_default_theme: false,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-10-25T10:00:00Z",
            },
          },
          {
            method: "POST",
            path: "/email-templates/preview",
            description: "Preview an email template with variables substituted.",
            auth: true,
            body: { name: "welcome", variables: { userName: "John" } },
            response: { html: "<html>Hi John...</html>" },
          },
          {
            method: "GET",
            path: "/github/commits",
            description: "Get recent commits from the platform GitHub repository.",
            
            params: {}, auth: true,
            response: {
              commits: [{ sha: "abc123", message: "Fix bug", author: "dev", date: "2026-10-26T10:00:00Z" }],
            },
          },
          {
            method: "GET",
            path: "/documentation/categories",
            description: "List all documentation categories.",
            
            params: {}, auth: true,
            response: {
              categories: [
                { id: "cat_001", name: "Getting Started", slug: "getting-started", displayOrder: 1 },
              ],
            },
          },
          {
            method: "POST",
            path: "/documentation/categories",
            description: "Create a new documentation category.",
            auth: true,
            body: { name: "API Reference", slug: "api-reference", displayOrder: 2 },
            response: {
              success: true,
              category: { id: "cat_002", name: "API Reference", slug: "api-reference" },
            },
          },
          // NOTE: GET /documentation/categories/:id does not exist
          // Use GET /documentation/categories and filter by ID client-side
          {
            method: "PUT",
            path: "/documentation/categories/:id",
            description: "Update a documentation category.",
            auth: true,
            body: { name: "Updated Name", displayOrder: 3 },
            response: {
              success: true,
              category: { id: "cat_001", name: "Updated Name" },
            },
          },
          {
            method: "DELETE",
            path: "/documentation/categories/:id",
            description: "Delete a documentation category.",
            
            body: {}, auth: true,
            response: { success: true, message: "Category deleted" },
          },
          {
            method: "POST",
            path: "/documentation/categories/reorder",
            description: "Reorder documentation categories.",
            auth: true,
            body: { order: ["cat_002", "cat_001"] },
            response: { success: true, message: "Categories reordered" },
          },
          {
            method: "GET",
            path: "/documentation/articles",
            description: "List all documentation articles.",
            
            params: {}, auth: true,
            response: {
              articles: [
                { id: "art_001", title: "Quick Start", slug: "quick-start", categoryId: "cat_001" },
              ],
            },
          },
          {
            method: "POST",
            path: "/documentation/articles",
            description: "Create a new documentation article.",
            auth: true,
            body: { title: "New Article", slug: "new-article", content: "Article content", categoryId: "cat_001" },
            response: {
              success: true,
              article: { id: "art_002", title: "New Article", slug: "new-article" },
            },
          },
          {
            method: "GET",
            path: "/documentation/articles/:id",
            description: "Get a specific documentation article.",
            
            params: {}, auth: true,
            response: {
              article: { id: "art_001", title: "Quick Start", content: "Full content..." },
            },
          },
          {
            method: "PUT",
            path: "/documentation/articles/:id",
            description: "Update a documentation article.",
            auth: true,
            body: { title: "Updated Title", content: "Updated content" },
            response: {
              success: true,
              article: { id: "art_001", title: "Updated Title" },
            },
          },
          {
            method: "DELETE",
            path: "/documentation/articles/:id",
            description: "Delete a documentation article.",
            
            body: {}, auth: true,
            response: { success: true, message: "Article deleted" },
          },
          {
            method: "POST",
            path: "/documentation/articles/reorder",
            description: "Reorder documentation articles within a category.",
            auth: true,
            body: { categoryId: "cat_001", order: ["art_002", "art_001"] },
            response: { success: true, message: "Articles reordered" },
          },
          {
            method: "POST",
            path: "/documentation/articles/:id/files",
            description: "Upload a file attachment to an article.",
            auth: true,
            body: { file: "<binary>" },
            response: {
              success: true,
              file: { id: "file_001", filename: "screenshot.png", articleId: "art_001" },
            },
          },
          {
            method: "DELETE",
            path: "/documentation/files/:id",
            description: "Delete a file attachment.",
            
            body: {}, auth: true,
            response: { success: true, message: "File deleted" },
          },
          {
            method: "GET",
            path: "/ssh-keys",
            description: "List all SSH keys across all organizations (admin view).",
            
            params: {}, auth: true,
            response: {
              sshKeys: [
                { id: "ssh_001", name: "Work Laptop", organizationId: "org_001", fingerprint: "SHA256:abcd..." },
              ],
            },
          },
          {
            method: "GET",
            path: "/ssh-keys/:keyId",
            description: "Get details of a specific SSH key.",
            
            params: {}, auth: true,
            response: {
              sshKey: { id: "ssh_001", name: "Work Laptop", publicKey: "ssh-ed25519 AAAA...", organizationId: "org_001" },
            },
          },
          {
            method: "POST",
            path: "/ssh-keys",
            description: "Create an SSH key for an organization (admin override).",
            auth: true,
            body: { name: "Admin Key", publicKey: "ssh-ed25519 AAAA...", organizationId: "org_001" },
            response: {
              success: true,
              sshKey: { id: "ssh_002", name: "Admin Key" },
            },
          },
          {
            method: "DELETE",
            path: "/ssh-keys/:keyId",
            description: "Delete an SSH key (admin override).",
            
            body: {}, auth: true,
            response: { success: true, message: "SSH key deleted" },
          },
          {
            method: "GET",
            path: "/networking/rdns",
            description: "Get platform-wide reverse DNS configuration.",
            
            params: {}, auth: true,
            response: {
              rdns: { baseDomain: "example.sky.network", enabled: true },
            },
          },
          {
            method: "PUT",
            path: "/networking/rdns",
            description: "Update reverse DNS configuration.",
            auth: true,
            body: { baseDomain: "newexample.sky.network" },
            response: {
              config: {
                id: "net_001",
                rdns_base_domain: "newexample.sky.network",
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "GET",
            path: "/organizations",
            description: "List all organizations on the platform.",
            
            params: {}, auth: true,
            response: {
              organizations: [{ id: "org_001", name: "Acme Corp", memberCount: 5 }],
            },
          },
          {
            method: "POST",
            path: "/organizations",
            description: "Create a new organization.",
            auth: true,
            body: { name: "New Corp" },
            response: { success: true, organization: { id: "org_002", name: "New Corp" } },
          },
          {
            method: "PUT",
            path: "/organizations/:id",
            description: "Update an organization.",
            auth: true,
            body: { name: "Updated Corp" },
            response: {
              message: "Organization updated",
              organization: {
                id: "org_001",
                name: "Updated Corp",
                owner_id: "user_001",
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/organizations/:id",
            description: "Delete an organization.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "POST",
            path: "/organizations/:id/members",
            description: "Add a user to an organization.",
            auth: true,
            body: { userId: "user_456", role: "member" },
            response: {
              success: true,
              member: {
                user_id: "user_456",
                organization_id: "org_001",
                role_id: "role_member",
                joined_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "PUT",
            path: "/organizations/:id/members/:userId",
            description: "Update a member's role in an organization.",
            auth: true,
            body: { role: "admin" },
            response: {
              message: "Member role updated",
              memberId: "user_456",
              newRole: "admin",
            },
          },
          {
            method: "DELETE",
            path: "/organizations/:id/members/:userId",
            description: "Remove a member from an organization.",
            
            body: {}, auth: true,
            response: {
              message: "Member removed",
              memberId: "user_456",
            },
          },
          {
            method: "GET",
            path: "/plans",
            description: "List all VPS plans available on the platform.",
            auth: true,
            params: {},
            response: {
              plans: [{ id: "g6-standard-2", label: "Shared 2GB", price: { hourly: 0.027, monthly: 20 } }],
            },
          },
          {
            method: "POST",
            path: "/plans",
            description: "Create a new VPS plan.",
            auth: true,
            body: { label: "Custom Plan", price: { hourly: 0.05, monthly: 40 } },
            response: { success: true, plan: { id: "plan_001" } },
          },
          {
            method: "PUT",
            path: "/plans/:id",
            description: "Update a VPS plan.",
            auth: true,
            body: { label: "Updated Plan", price: { hourly: 0.06, monthly: 45 } },
            response: {
              success: true,
              plan: {
                id: "g6-standard-2",
                label: "Updated Plan",
                provider: "provider_001",
                type_class: "standard",
                price: { hourly: 0.06, monthly: 45 },
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/plans/:id",
            description: "Delete a VPS plan.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "GET",
            path: "/providers",
            description: "List all configured infrastructure providers.",
            auth: true,
            params: {},
            response: {
              providers: [{ id: "provider_001", name: "Primary Provider", type: "cloud", status: "active" }],
            },
          },
          {
            method: "POST",
            path: "/providers",
            description: "Add a new infrastructure provider.",
            auth: true,
            body: { name: "New Provider", type: "cloud", apiToken: "token" },
            response: { success: true, provider: { id: "prov_001" } },
          },
          {
            method: "PUT",
            path: "/providers/:id",
            description: "Update a provider configuration.",
            auth: true,
            body: { name: "Updated Provider", apiToken: "newtoken" },
            response: {
              success: true,
              provider: {
                id: "provider_001",
                name: "Updated Provider",
                type: "cloud",
                status: "active",
                metadata: { regions_enabled: 10 },
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/providers/:id",
            description: "Remove a provider.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "GET",
            path: "/providers/:id/regions",
            description: "Get available regions for a provider.",
            auth: true,
            params: {},
            response: {
              regions: [{ id: "us-east", label: "Newark, NJ", country: "US", enabled: true }],
            },
          },
          {
            method: "PUT",
            path: "/providers/:id/regions",
            description: "Update provider region configuration.",
            auth: true,
            body: { mode: "custom", regions: ["us-east", "us-west"] },
            response: {
              success: true,
              mode: "custom",
              allowedRegions: ["us-east", "us-west"],
              message: "Configured 2 allowed regions",
            },
          },
          {
            method: "POST",
            path: "/providers/:id/validate",
            description: "Validate provider credentials.",
            
            body: {}, auth: true,
            response: { valid: true, message: "Credentials are valid" },
          },
          {
            method: "PUT",
            path: "/providers/reorder",
            description: "Reorder providers for display priority.",
            auth: true,
            body: { order: ["provider_001", "provider_002"] },
            response: {
              success: true,
              providers: [
                { id: "provider_001", name: "Primary Provider", type: "cloud", display_order: 1 },
                { id: "provider_002", name: "Secondary Provider", type: "cloud", display_order: 2 },
              ],
            },
          },
          {
            method: "GET",
            path: "/servers",
            description: "Get list of infrastructure servers.",
            
            params: {}, auth: true,
            response: {
              servers: [{ id: "srv_001", hostname: "node1", status: "online", provider: "provider_001" }],
            },
          },
          {
            method: "GET",
            path: "/stackscripts/configs",
            description: "List curated StackScript configurations.",
            
            params: {}, auth: true,
            response: {
              configs: [{ id: 12345, label: "LAMP Stack", description: "Linux Apache MySQL PHP" }],
            },
          },
          {
            method: "POST",
            path: "/stackscripts/configs",
            description: "Create a new StackScript configuration.",
            auth: true,
            body: { label: "MEAN Stack", scriptId: 12346 },
            response: { success: true, config: { id: 12347 } },
          },
          {
            method: "PUT",
            path: "/stackscripts/configs/:id",
            description: "Update a StackScript configuration.",
            auth: true,
            body: { label: "Updated MEAN Stack" },
            response: {
              success: true,
              config: {
                id: 12345,
                label: "Updated MEAN Stack",
                description: "MongoDB Express Angular Node.js",
                script_id: 12346,
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "DELETE",
            path: "/stackscripts/configs/:id",
            description: "Delete a StackScript configuration.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "GET",
            path: "/tickets/:id/replies",
            description: "Get all replies for an admin ticket view.",
            auth: true,
            params: {},
            response: {
              replies: [{ id: "reply_001", message: "Customer reply", createdAt: "2026-10-24T10:00:00Z" }],
            },
          },
          {
            method: "GET",
            path: "/tickets/:id/stream",
            description: "SSE stream for admin ticket updates.",
            auth: false,
            params: { token: "ADMIN_TOKEN" },
            response: { eventStream: true },
          },
          {
            method: "GET",
            path: "/upstream/plans",
            description: "Fetch available plans from upstream provider.",
            
            params: {}, auth: true,
            response: {
              plans: [{ id: "g6-standard-1", label: "Nanode 1GB", price: { hourly: 0.0075 } }],
            },
          },
          {
            method: "GET",
            path: "/upstream/regions",
            description: "Fetch available regions from upstream provider.",
            
            params: {}, auth: true,
            response: {
              regions: [{ id: "us-east", label: "Newark, NJ" }],
            },
          },
          {
            method: "GET",
            path: "/upstream/stackscripts",
            description: "Fetch available StackScripts from upstream provider.",
            
            params: {}, auth: true,
            response: {
              stackscripts: [{ id: 12345, label: "My Script" }],
            },
          },
          {
            method: "GET",
            path: "/users/:id",
            description: "Get a specific user by ID.",
            
            params: {}, auth: true,
            response: {
              user: { id: "user_123", email: "user@example.com", role: "user", status: "active" },
            },
          },
          {
            method: "GET",
            path: "/users/:id/detail",
            description: "Get detailed user information including billing and VPS summary.",
            
            params: {}, auth: true,
            response: {
              user: {
                id: "user_123",
                email: "user@example.com",
                billing: { totalSpent: 450.75 },
                vpsCount: 3,
              },
            },
          },
          {
            method: "GET",
            path: "/users/search",
            description: "Search users by email or name.",
            auth: true,
            params: { q: "user@example.com" },
            response: {
              users: [{ id: "user_123", email: "user@example.com" }],
            },
          },
          {
            method: "DELETE",
            path: "/users/:id",
            description: "Delete a user account.",
            
            body: {}, auth: true,
            response: null,
          },
          {
            method: "GET",
            path: "/egress/pricing",
            description: "Get current egress pricing configuration.",
            
            params: {}, auth: true,
            response: {
              pricing: { basePricePerGB: 0.01, regions: [{ id: "us-east", pricePerGB: 0.008 }] },
            },
          },
          {
            method: "POST",
            path: "/egress/pricing/sync",
            description: "Sync egress pricing from upstream provider.",
            
            body: {}, auth: true,
            response: { success: true, synced: true },
          },
          {
            method: "PUT",
            path: "/egress/pricing/:regionId",
            description: "Update egress pricing for a specific region.",
            auth: true,
            body: { pricePerGB: 0.009 },
            response: {
              success: true,
              region: {
                id: "us-east",
                price_per_gb: 0.009,
                updated_at: "2026-10-25T10:00:00Z",
              },
            },
          },
          {
            method: "GET",
            path: "/egress/live-usage",
            description: "Get live egress usage across all organizations.",
            
            params: {}, auth: true,
            response: {
              usage: [{ organizationId: "org_001", currentUsageGB: 125.5, poolQuotaGB: 1000 }],
            },
          },
          {
            method: "POST",
            path: "/egress/execute",
            description:
              "Execute monthly egress live billing for preview cycles (charge organizations). Pass month as YYYY-MM or YYYY-MM-01.",
            auth: true,
            body: { month: "2026-07" },
            response: {
              result: {
                success: true,
                billedCount: 15,
                failedCount: 0,
                invoiceCount: 15,
                errors: [],
              },
            },
          },
          {
            method: "POST",
            path: "/egress/retry-failed",
            description:
              "Reset failed monthly egress billing cycles back to preview so they can be re-collected via POST /egress/execute. Never touches billed or void cycles. month is required (YYYY-MM or YYYY-MM-01); optional organization_id, pool_id, or cycle_id scopes the reset.",
            auth: true,
            body: {
              month: "2026-07",
              organization_id: "org_001",
              pool_id: "global",
              cycle_id: "cycle_001",
            },
            response: {
              result: {
                resetCount: 1,
                cycleIds: ["cycle_001"],
              },
            },
          },
          {
            method: "GET",
            path: "/egress/history",
            description: "Get egress billing history.",
            auth: true,
            params: { month: "2026-07" },
            response: {
              cycles: [{ id: "egress_001", status: "billed", total_amount: 1.25, billing_month: "2026-07-01" }],
            },
          },
          {
            method: "GET",
            path: "/blog/categories",
            description: "List all blog categories with post counts.",
            auth: true,
            params: {},
            response: {
              success: true,
              categories: [
                { id: "cat_1", name: "Engineering", slug: "engineering", description: "Technical deep dives", display_order: 1, post_count: 12 },
              ],
            },
          },
          {
            method: "POST",
            path: "/blog/categories",
            description: "Create a blog category.",
            auth: true,
            body: { name: "Engineering", description: "Technical deep dives", display_order: 1 },
            response: { success: true, category: { id: "cat_1", name: "Engineering", slug: "engineering" } },
          },
          {
            method: "PUT",
            path: "/blog/categories/:id",
            description: "Update a blog category. Passing null clears description.",
            auth: true,
            body: { name: "Engineering", description: "Updated", display_order: 2 },
            response: { success: true, category: { id: "cat_1", name: "Engineering" } },
          },
          {
            method: "DELETE",
            path: "/blog/categories/:id",
            description: "Delete a blog category.",
            auth: true,
            body: {},
            response: { success: true, message: "Category deleted" },
          },
          {
            method: "POST",
            path: "/blog/categories/reorder",
            description: "Persist drag-and-drop ordering of categories.",
            auth: true,
            body: { orders: [{ id: "cat_1", display_order: 1 }, { id: "cat_2", display_order: 2 }] },
            response: { success: true, message: "Categories reordered" },
          },
          {
            method: "GET",
            path: "/blog/posts",
            description: "Admin list of posts (includes drafts) with filters and pagination.",
            auth: true,
            params: { status: "draft", category_id: "cat_1", search: "billing", page: 1, limit: 10 },
            response: {
              success: true,
              posts: [
                { id: "post_1", title: "Draft post", slug: "draft-post", status: "draft", author_name: "Admin", category_name: "Engineering", tags: [] },
              ],
              pagination: { currentPage: 1, totalItems: 1, itemsPerPage: 10 },
            },
          },
          {
            method: "POST",
            path: "/blog/posts",
            description: "Create a blog post (draft by default). author_id is forced to the admin user.",
            auth: true,
            body: { title: "New post", content: "<p>Body</p>", excerpt: "Summary", category_id: "cat_1", status: "draft", tag_ids: ["tag_1"] },
            response: { success: true, post: { id: "post_2", title: "New post", slug: "new-post", status: "draft", tags: [] } },
          },
          {
            method: "GET",
            path: "/blog/posts/:id",
            description: "Fetch a single post with joins (category, author, tags).",
            auth: true,
            params: {},
            response: {
              success: true,
              post: { id: "post_1", title: "Post", author_name: "Admin", category_name: "Engineering", tags: [{ id: "tag_1", name: "release", slug: "release" }] },
            },
          },
          {
            method: "PUT",
            path: "/blog/posts/:id",
            description: "Update a post. Null clears nullable fields; tag_ids rewrites tags.",
            auth: true,
            body: { title: "Updated", status: "published", category_id: "cat_1", tag_ids: ["tag_1"] },
            response: { success: true, post: { id: "post_1", title: "Updated", status: "published" } },
          },
          {
            method: "DELETE",
            path: "/blog/posts/:id",
            description: "Soft-delete a post (sets deleted_at).",
            auth: true,
            body: {},
            response: { success: true, message: "Post deleted" },
          },
          {
            method: "POST",
            path: "/blog/posts/:id/cover-image",
            description: "Upload a cover image (multipart field 'cover').",
            auth: true,
            body: { cover: "<binary image file>" },
            response: { success: true, coverImageUrl: "/api/blog/images/abc123.jpg" },
          },
          {
            method: "DELETE",
            path: "/blog/posts/:id/cover-image",
            description: "Remove a post's cover image and delete the file.",
            auth: true,
            body: {},
            response: { success: true, message: "Cover image removed" },
          },
          {
            method: "GET",
            path: "/blog/tags",
            description: "List all blog tags with post counts.",
            auth: true,
            params: {},
            response: { success: true, tags: [{ id: "tag_1", name: "release", slug: "release", post_count: 8 }] },
          },
          {
            method: "POST",
            path: "/blog/tags",
            description: "Create a blog tag (slug auto-generated).",
            auth: true,
            body: { name: "release" },
            response: { success: true, tag: { id: "tag_1", name: "release", slug: "release" } },
          },
          {
            method: "DELETE",
            path: "/blog/tags/:id",
            description: "Delete a blog tag.",
            auth: true,
            body: {},
            response: { success: true, message: "Tag deleted" },
          },
          {
            method: "GET",
            path: "/enhance/status",
            description: "Return Enhance hosting feature status (env, runtime toggle, last health check).",
            auth: true,
            params: {},
            response: { hardEnabled: true, envConfigured: true, missingEnv: [], runtimeEnabled: true, effectiveEnabled: true, lastHealthCheckAt: "2026-10-26T10:00:00Z", lastHealthStatus: "ok", lastHealthMessage: "Connected" },
          },
          {
            method: "PATCH",
            path: "/enhance/status",
            description: "Enable or disable Enhance hosting at runtime. Returns 409 if active subscriptions exist while disabling.",
            auth: true,
            body: { enabled: true },
            response: { hardEnabled: true, envConfigured: true, runtimeEnabled: true, effectiveEnabled: true, lastHealthStatus: "ok" },
          },
          {
            method: "POST",
            path: "/enhance/status/test",
            description: "Run an Enhance API connectivity check and persist the result.",
            auth: true,
            body: {},
            response: { success: true, message: "Enhance API reachable" },
          },
          {
            method: "GET",
            path: "/enhance/plans",
            description: "List all hosting plans (DB-backed).",
            auth: true,
            params: {},
            response: { plans: [{ id: "plan_1", enhance_plan_id: "enh_plan_1", name: "Starter", price_monthly: 9.99, is_active: true }] },
          },
          {
            method: "POST",
            path: "/enhance/plans/sync",
            description: "Sync hosting plans from Enhance.",
            auth: true,
            body: {},
            response: { synced: 3, deleted: 0, deactivated: 1, plans: [] },
          },
          {
            method: "PUT",
            path: "/enhance/plans/:id",
            description: "Update a hosting plan (price, active, service_type).",
            auth: true,
            body: { price_monthly: 12.99, is_active: true, service_type: "shared" },
            response: { plan: { id: "plan_1", price_monthly: 12.99 } },
          },
          {
            method: "DELETE",
            path: "/enhance/plans/:id",
            description: "Hard-delete a hosting plan (blocked if active subscriptions exist).",
            auth: true,
            body: {},
            response: { deleted: { id: "plan_1", name: "Starter" } },
          },
          {
            method: "DELETE",
            path: "/enhance/plans/purge-orphans",
            description: "Hard-delete plans with no Enhance id or inactive.",
            auth: true,
            body: {},
            response: { deleted: 2, plans: [{ id: "plan_2", name: "Old Plan" }] },
          },
          {
            method: "POST",
            path: "/enhance/orgs/:orgId/sync-customer",
            description: "Provision an Enhance customer id for an org that lacks one.",
            auth: true,
            body: {},
            response: { success: true, enhance_customer_id: "enh_cust_123" },
          },
          {
            method: "GET",
            path: "/enhance/subscriptions",
            description: "Admin list of hosting subscriptions with billing metadata.",
            auth: true,
            params: { status: "attention", attention: true, organization_id: "org_1", page: 1, limit: 10 },
            response: {
              subscriptions: [
                { id: "host_1", domain: "example.com", status: "active", organization_name: "Acme", plan_name: "Starter", price_monthly: 9.99, latest_billing_status: "paid" },
              ],
              pagination: { total: 1, page: 1, limit: 10, offset: 0, totalPages: 1 },
            },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/suspend",
            description: "Suspend a hosting subscription and its Enhance website.",
            auth: true,
            body: {},
            response: { success: true, message: "Subscription suspended" },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/unsuspend",
            description: "Admin: reactivate a suspended hosting subscription.",
            auth: true,
            body: {},
            response: { success: true, message: "Subscription reactivated" },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/retry-billing",
            description: "Retry billing for an overdue hosting subscription.",
            auth: true,
            body: {},
            response: { success: true, invoiceId: "inv_1" },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/invoice",
            description: "Ensure an invoice exists for the latest paid/refunded cycle.",
            auth: true,
            body: {},
            response: { success: true, invoiceId: "inv_1" },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/refund",
            description: "Issue a USD wallet-credit refund to the subscription's main wallet.",
            auth: true,
            body: { amount: 5, reason: "Service credit" },
            response: { success: true, refundId: "refund_1" },
          },
          {
            method: "GET",
            path: "/enhance/subscriptions/health",
            description: "Counts of hosting subscriptions by status, including error and missing-on-Enhance rows.",
            auth: true,
            params: {},
            response: { active: 4, suspended: 1, cancelled: 2, error: 2, provisioning: 0, missing_on_enhance: 1, needs_attention: 2 },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/sync-status",
            description: "Refresh local hosting status from Enhance. Does not debit or credit the wallet.",
            auth: true,
            body: {},
            response: { success: true, previous_status: "error", next_status: "cancelled", missing_on_enhance: true, error_reason: "Not found on Enhance" },
          },
          {
            method: "POST",
            path: "/enhance/subscriptions/:id/mark-canceled",
            description: "Mark a local hosting subscription canceled without deleting Enhance or touching the wallet.",
            auth: true,
            body: {},
            response: { success: true, subscription: { id: "host_1", status: "cancelled" } },
          },
          {
            method: "GET",
            path: "/linode/status",
            description: "Return VPS (Linode) hosting feature status.",
            auth: true,
            params: {},
            response: { hardEnabled: true, envConfigured: true, missingEnv: [], runtimeEnabled: true, effectiveEnabled: true },
          },
          {
            method: "PATCH",
            path: "/linode/status",
            description: "Enable or disable VPS hosting at runtime. Returns 409 if active instances exist while disabling.",
            auth: true,
            body: { enabled: true },
            response: { hardEnabled: true, envConfigured: true, runtimeEnabled: true, effectiveEnabled: true },
          },
          {
            method: "GET",
            path: "/platform/maintenance",
            description: "Return maintenance mode, message, registration gate, and bypass-code-configured flag.",
            auth: true,
            params: {},
            response: { maintenanceMode: false, maintenanceMessageHtml: "<p>Maintenance window Sunday.</p>", registrationDisabled: false, bypassCodeConfigured: true },
          },
          {
            method: "PUT",
            path: "/platform/maintenance",
            description: "Update maintenance mode / message / registration gate.",
            auth: true,
            body: { maintenanceMode: true, maintenanceMessageHtml: "<p>Down for maintenance.</p>", registrationDisabled: false },
            response: { maintenanceMode: true, maintenanceMessageHtml: "<p>Down for maintenance.</p>", registrationDisabled: false, bypassCodeConfigured: true },
          },
          {
            method: "POST",
            path: "/platform/maintenance/code",
            description: "Reveal the maintenance bypass code after re-authenticating with the admin password.",
            auth: true,
            body: { password: "Sup3rSecure!" },
            response: { configured: true, code: "BYPASS-1234" },
          },
          {
            method: "GET",
            path: "/fraud-checks",
            description: "List fraud-screening checks with filters.",
            auth: true,
            params: { status: "blocked", check_type: "registration", search: "1.2.3.4", score_min: 50, limit: 50, offset: 0 },
            response: { checks: [{ id: "fc_1", status: "blocked", check_type: "registration", score: 85, user_email: "admin@example.com", organization_name: "Acme" }], total: 1 },
          },
          {
            method: "GET",
            path: "/fraud-checks/:id",
            description: "Fetch a single fraud check.",
            auth: true,
            params: {},
            response: { check: { id: "fc_1", status: "blocked", score: 85, user_email: "admin@example.com" } },
          },
          {
            method: "POST",
            path: "/fraud-checks/:id/review",
            description: "Review a fraud check. Allow removes the linked FLP block; block creates/refreshes a linked block; trust writes a manual trusted decision. Returns 409 if FLP would overwrite existing trust.",
            auth: true,
            body: { action: "allow", reason: "Manually verified customer" },
            response: { check: { id: "fc_1", action_taken: "allowed", review_reason: "Manually verified customer" } },
          },
          {
            method: "GET",
            path: "/fraud-checks/stats/summary",
            description: "Aggregated fraud-check statistics.",
            auth: true,
            params: {},
            response: {
              stats: { total_checks: 1200, blocked: 30, flagged: 50, allowed: 1120, today_checks: 12, today_blocked: 1, today_registration: 8, today_payment: 4, avg_score: 12.5 },
              by_type: [{ check_type: "registration", count: 800, blocked: 20, flagged: 30 }],
            },
          },
          {
            method: "GET",
            path: "/fraud-checks/config",
            description: "Read FraudLabsPro screening configuration.",
            auth: true,
            params: {},
            response: { config: { enabled: true, rejectScore: 80, rejectVpn: true, rejectProxy: true, rejectTor: true, rejectDisposableEmail: true, flaggedPaymentAction: "deny" } },
          },
          {
            method: "PUT",
            path: "/fraud-checks/config",
            description: "Update FraudLabsPro screening configuration.",
            auth: true,
            body: { enabled: true, rejectScore: 80, rejectVpn: true, rejectProxy: true, rejectTor: true, rejectDisposableEmail: true, flaggedPaymentAction: "deny" },
            response: { config: { enabled: true, rejectScore: 80, rejectVpn: true, rejectProxy: true, rejectTor: true, rejectDisposableEmail: true, flaggedPaymentAction: "deny" } },
          },
          {
            method: "GET",
            path: "/fraud-checks/ip-decisions",
            description: "List FraudLabsPro IP decisions (trusted/blocked) with pagination. summary is always global (unfiltered); pagination.total reflects the current q/decision/origin filter.",
            auth: true,
            params: { limit: 25, offset: 0, q: "203.0.113", decision: "blocked", origin: "fraudlabspro" },
            response: {
              success: true,
              decisions: [{ id: "dec_1", ipAddress: "1.2.3.4", decision: "blocked", origin: "fraudlabspro", reason: "High FLP score", expiresAt: null }],
              pagination: { total: 1, limit: 25, offset: 0 },
              summary: { total: 1, blocked: 1, trusted: 0 },
            },
          },
          {
            method: "POST",
            path: "/fraud-checks/ip-decisions",
            description: "Create or replace a manual trusted/blocked IP decision. Admin edits may change trust.",
            auth: true,
            body: { ipAddress: "1.2.3.4", decision: "trusted", reason: "Office egress", expiresAt: null },
            response: { success: true, decision: { id: "dec_2", ipAddress: "1.2.3.4", decision: "trusted", origin: "manual" } },
          },
          {
            method: "PATCH",
            path: "/fraud-checks/ip-decisions/:id",
            description: "Update a FraudLabsPro IP decision (decision, reason, expiry).",
            auth: true,
            body: { decision: "blocked", reason: "Manual block", expiresAt: "2026-11-01T00:00:00Z" },
            response: { success: true, decision: { id: "dec_2", ipAddress: "1.2.3.4", decision: "blocked", origin: "manual" } },
          },
          {
            method: "DELETE",
            path: "/fraud-checks/ip-decisions/:id",
            description: "Delete a FraudLabsPro IP decision.",
            auth: true,
            body: {},
            response: { success: true },
          },
          {
            method: "GET",
            path: "/rate-limits/accounts/search",
            description: "Search user accounts by email/name with their recent IPs and active override.",
            auth: true,
            params: { q: "admin", limit: 10 },
            response: {
              success: true,
              accounts: [
                { id: "user_1", email: "admin@example.com", name: "Admin", createdAt: "2026-01-01T00:00:00Z", recentIps: [{ ip: "1.2.3.4", lastSeen: "2026-10-26T00:00:00Z", count: 5, sources: ["login"] }], activeOverride: null },
              ],
            },
          },
          {
            method: "GET",
            path: "/rate-limits/ip-activity",
            description: "Aggregate IP activity over a time window.",
            auth: true,
            params: { hours: 24, q: "1.2.3", limit: 50, offset: 0 },
            response: {
              success: true,
              ips: [
                { ip: "1.2.3.4", firstSeen: "2026-10-20T00:00:00Z", lastSeen: "2026-10-26T00:00:00Z", totalEvents: 12, loginCount: 3, failedLoginCount: 1, ipRuleStatus: "none" },
              ],
              pagination: { total: 1, limit: 50, offset: 0 },
            },
          },
          {
            method: "GET",
            path: "/rate-limits/ip-activity/events",
            description: "Detailed events for a specific IP.",
            auth: true,
            params: { ip: "1.2.3.4", hours: 24, limit: 25, offset: 0 },
            response: {
              success: true,
              events: [
                { id: "evt_1", eventType: "auth.login", message: "Login succeeded", status: "success", ipAddress: "1.2.3.4", createdAt: "2026-10-26T00:00:00Z" },
              ],
              pagination: { total: 1, limit: 25, offset: 0 },
            },
          },
          {
            method: "GET",
            path: "/refunds",
            description: "List refunds with filters.",
            auth: true,
            params: { status: "pending", organization_id: "org_1", limit: 50, offset: 0 },
            response: { refunds: [{ id: "refund_1", amount: 25, currency: "USD", status: "pending", reason: "Service credit" }] },
          },
          {
            method: "GET",
            path: "/refunds/context",
            description:
              "Preview refund context for an org before create. Provide organization_id plus original_transaction_id. Historical PayPal-capture fields remain for reading legacy refunds; new refunds are wallet-credit only.",
            auth: true,
            params: {
              organization_id: "org_1",
              original_transaction_id: "txn_1",
            },
            response: {
              walletBalance: 40,
              currency: "USD",
            },
          },
          {
            method: "POST",
            path: "/refunds",
            description:
              "Create a refund record (wallet-credit paths only — hosting cancellation / VPS prorate). Provider refunds are retired with PayPal; use the manual wallet-adjust endpoint (POST /api/admin/billing/transactions) for goodwill credits on wallet top-ups.",
            auth: true,
            body: {
              organization_id: "org_1",
              user_id: "user_1",
              amount: 25,
              currency: "USD",
              reason: "Service credit",
              original_transaction_id: "txn_1",
            },
            response: { refundId: "refund_1", status: "pending" },
          },
          {
            method: "GET",
            path: "/refunds/:id",
            description: "Fetch a single refund.",
            auth: true,
            params: {},
            response: { refund: { id: "refund_1", amount: 25, status: "pending", reason: "Service credit", user_email: "admin@example.com", organization_name: "Acme" } },
          },
          {
            method: "POST",
            path: "/refunds/:id/process",
            description:
              "Process a pending refund (hosting-wallet path only — credits the main wallet under FOR UPDATE). Non-hosting refunds return 400: provider refunds are retired; use the manual wallet-adjust endpoint.",
            auth: true,
            body: {},
            response: { success: true, message: "Refund processed to wallet" },
          },
          {
            method: "POST",
            path: "/refunds/:id/cancel",
            description: "Cancel a pending refund.",
            auth: true,
            body: {},
            response: { success: true, message: "Refund cancelled" },
          },
          {
            method: "DELETE",
            path: "/servers/:id",
            description: "Delete a server/vps instance (and its upstream provider instance).",
            auth: true,
            body: {},
            response: { contentType: "empty", body: "204 No Content" },
          },
          {
            method: "POST",
            path: "/servers/:id/boot",
            description: "Boot a stopped server.",
            auth: true,
            body: {},
            response: { success: true, message: "Boot initiated" },
          },
          {
            method: "POST",
            path: "/servers/:id/reboot",
            description: "Reboot a server.",
            auth: true,
            body: {},
            response: { success: true, message: "Reboot initiated" },
          },
          {
            method: "POST",
            path: "/servers/:id/shutdown",
            description: "Shut down a server.",
            auth: true,
            body: {},
            response: { success: true, message: "Shutdown initiated" },
          },
          {
            method: "PUT",
            path: "/users/:id/status",
            description: "Update a user's status (active/inactive/suspended). Admins are protected.",
            auth: true,
            body: { status: "suspended", reason: "Abuse" },
            response: { message: "User status updated to suspended", user: { id: "user_1", email: "admin@example.com", status: "suspended", reason: "Abuse" } },
          },
          {
            method: "POST",
            path: "/users/:id/unlock",
            description: "Clear a user's brute-force lockout.",
            auth: true,
            body: {},
            response: { message: "Lockout cleared for admin@example.com" },
          },
          {
            method: "POST",
            path: "/users/bulk-delete",
            description: "Delete multiple users (cannot include your own account).",
            auth: true,
            body: { userIds: ["user_2", "user_3"] },
            response: { deleted: [{ id: "user_2", name: "Bob", email: "bob@example.com" }], skipped: [{ id: "user_3", name: "Carol", email: "carol@example.com", reason: "Has active resources" }] },
          },
          {
            method: "POST",
            path: "/users/impersonation/exit",
            description: "End an impersonation session and restore the admin identity. Sets the auth cookie.",
            auth: true,
            body: {},
            response: { adminToken: "jwt_admin_token", admin: { id: "user_1", email: "admin@example.com", name: "Admin", role: "admin", twoFactorEnabled: true, organizationId: "org_1" }, message: "Impersonation session ended successfully" },
          },
          {
            method: "GET",
            path: "/volume-billing/pricing",
            description: "Return volume storage pricing config, rates, and a 50GB preview.",
            auth: true,
            params: {},
            response: {
              pricing: { base_price_per_gb_month: 0.08, markup_price_per_gb_month: 0.02, min_size_gb: 10, max_size_gb: 10240, is_active: true },
              rates: { per_gb_month: 0.1, per_gb_hour: 0.000138 },
              preview: { min_size_gb_monthly: 1, max_size_gb_monthly: 1024, sample_50gb_monthly: 5, sample_50gb_hourly: 0.0069 },
            },
          },
          {
            method: "PUT",
            path: "/volume-billing/pricing",
            description: "Update volume storage pricing config.",
            auth: true,
            body: { base_price_per_gb_month: 0.08, markup_price_per_gb_month: 0.02, min_size_gb: 10, max_size_gb: 10240, is_active: true },
            response: { pricing: { base_price_per_gb_month: 0.08, is_active: true }, rates: { per_gb_month: 0.1, per_gb_hour: 0.000138 } },
          },
          {
            method: "GET",
            path: "/volume-billing/targets",
            description: "List organizations with attachable VPS instances (for volume attach).",
            auth: true,
            params: { org_id: "org_1" },
            response: { targets: [{ organization_id: "org_1", organization_name: "Acme", instances: [{ id: "vps_1", label: "web-01", status: "running", region: "us-east" }] }] },
          },
          {
            method: "GET",
            path: "/volume-billing/volumes",
            description: "List volumes across orgs with filters.",
            auth: true,
            params: { region: "us-east", status: "active", org_id: "org_1" },
            response: { volumes: [{ id: "vol_1", label: "data", size_gb: 50, status: "active", region: "us-east", organization_name: "Acme", vps_label: "web-01" }] },
          },
          {
            method: "POST",
            path: "/volume-billing/volumes",
            description: "Create and attach a volume to a VPS.",
            auth: true,
            body: { organization_id: "org_1", vps_id: "vps_1", label: "data", size_gb: 50, encryption_enabled: false },
            response: { volume: { id: "vol_1", label: "data", size_gb: 50, status: "active" }, billing: { success: true, hourlyRate: 0.0069, message: "Volume created" } },
          },
          {
            method: "DELETE",
            path: "/volume-billing/volumes/:id",
            description: "Delete a volume.",
            auth: true,
            body: {},
            response: { success: true, message: "Volume deleted" },
          },
          {
            method: "POST",
            path: "/volume-billing/volumes/:id/attach",
            description: "Attach a volume to a VPS.",
            auth: true,
            body: { vps_id: "vps_1" },
            response: { volume: { id: "vol_1", vps_id: "vps_1", status: "active" } },
          },
          {
            method: "POST",
            path: "/volume-billing/volumes/:id/detach",
            description: "Detach a volume from its VPS.",
            auth: true,
            body: {},
            response: { volume: { id: "vol_1", vps_id: null, status: "detached" } },
          },
          {
            method: "PUT",
            path: "/volume-billing/volumes/:id/resize",
            description: "Grow a volume (shrink not supported).",
            auth: true,
            body: { size_gb: 100 },
            response: { volume: { id: "vol_1", size_gb: 100 } },
          },
          {
            method: "GET",
            path: "/volume-billing/volumes/:id/billing",
            description: "Return billing records and a summary for a volume.",
            auth: true,
            params: { start_date: "2026-10-01T00:00:00Z", end_date: "2026-10-31T23:59:59Z" },
            response: {
              billing_records: [
                { id: "chg_1", volume_id: "vol_1", size_gb: 50, price_per_gb_hour: 0.000138, hours_billed: 720, total_amount: 5, status: "billed", created_at: "2026-10-31T23:59:59Z", volume_label: "data" },
              ],
              summary: { total_charges: 5, total_gb_hours: 36000, volume_count: 1, failed_count: 0 },
            },
          },
          {
            method: "GET",
            path: "/volume-billing/volumes/overview",
            description: "Platform-wide volume overview (totals, by-status, by-org, pricing).",
            auth: true,
            params: {},
            response: {
              stats: { total_volumes: 12, active_volumes: 10, total_capacity_gb: 600 },
              by_status: [{ status: "active", count: 10, total_gb: 500 }, { status: "deleted", count: 2, total_gb: 100 }],
              by_organization: [{ id: "org_1", name: "Acme", volume_count: 5, total_gb: 250 }],
              pricing: { is_active: true },
            },
          },

        ],
      },
      {
        title: "Site Status",
        base: `${apiBase}/site-status`,
        description: "Public platform status flags surfaced before login (maintenance mode, registration gate).",
        icon: <Activity className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "Return maintenance-mode and registration-disabled flags. Fails open to { false, false } on error.",
            auth: false,
            params: {},
            response: {
              maintenanceMode: false,
              registrationDisabled: false,
              maintenanceMessageHtml: "<p>Scheduled maintenance Sunday 02:00 UTC.</p>",
            },
          },
        ],
      },
      {
        title: "Blog",
        base: `${apiBase}/blog`,
        description: "Public marketing blog: posts, categories, tags, and cover-image assets.",
        icon: <BookOpen className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/posts",
            description:
              "List published blog posts with pagination and optional category/tag/year/search filters.",
            auth: false,
            params: { page: 1, limit: 9, category: "engineering", tag: "release", year: 2026, search: "vps" },
            response: {
              posts: [
                {
                  id: "post_001",
                  title: "Announcing hourly billing",
                  slug: "announcing-hourly-billing",
                  excerpt: "Pay only for what you use.",
                  cover_image_url: "/api/blog/images/abc123.jpg",
                  published_at: "2026-10-20T00:00:00Z",
                  published_year: 2026,
                  category_name: "Engineering",
                  category_slug: "engineering",
                  author_name: "Sky Panel",
                  tags: [{ id: "tag_1", name: "release", slug: "release" }],
                },
              ],
              pagination: { currentPage: 1, totalItems: 42, itemsPerPage: 9 },
            },
          },
          {
            method: "GET",
            path: "/posts/:year/:slug",
            description: "Fetch a single published post by its year and slug.",
            auth: false,
            params: {},
            response: {
              post: {
                id: "post_001",
                title: "Announcing hourly billing",
                slug: "announcing-hourly-billing",
                content: "<p>Full HTML body...</p>",
                published_at: "2026-10-20T00:00:00Z",
                published_year: 2026,
                category_name: "Engineering",
                category_slug: "engineering",
                author_name: "Sky Panel",
                tags: [{ id: "tag_1", name: "release", slug: "release" }],
              },
            },
          },
          {
            method: "GET",
            path: "/categories",
            description: "List blog categories with post counts.",
            auth: false,
            params: {},
            response: {
              categories: [
                { id: "cat_1", name: "Engineering", slug: "engineering", description: "Technical deep dives", post_count: 12 },
              ],
            },
          },
          {
            method: "GET",
            path: "/tags",
            description: "List blog tags with post counts.",
            auth: false,
            params: {},
            response: {
              tags: [{ id: "tag_1", name: "release", slug: "release", post_count: 8 }],
            },
          },
          {
            method: "GET",
            path: "/images/:filename",
            description: "Serve a blog cover image (binary). Path traversal in :filename is rejected.",
            auth: false,
            params: {},
            response: { contentType: "image/jpeg", body: "<binary stream>" },
          },
        ],
      },
      {
        title: "Platform Health",
        base: `${apiBase}/health`,
        description:
          "Public and authenticated health check endpoints.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "Basic health check.",
            auth: false,
            params: {},
            response: {
              success: true,
              message: "API is healthy",
              timestamp: "2026-10-25T10:00:00Z",
            },
          },
          {
            method: "GET",
            path: "/status",
            description: "Public platform status with VPS counts.",
            
            params: {}, auth: false,
            response: {
              status: "operational",
              vpsStats: { running: 150, stopped: 20, provisioning: 5 },
              updatedAt: "2026-10-25T10:00:00Z",
            },
          },
          {
            method: "GET",
            path: "/detailed",
            description: "Detailed health check with rate limiting info.",

            params: {}, auth: true,
            response: {
              health: "ok",
              rateLimiting: { status: "healthy" },
            },
          },
          {
            method: "GET",
            path: "/stats",
            description: "VPS infrastructure metrics.",
            
            params: {}, auth: false,
            response: {
              totalInstances: 175,
              byStatus: { running: 150, stopped: 20 },
            },
          },
          {
            method: "GET",
            path: "/platform-stats",
            description: "All-time platform statistics for about page.",
            
            params: {}, auth: false,
            response: {
              totalVPS: 500,

            },
          },
          {
            method: "GET",
            path: "/metrics",
            description:
              "Rolling metrics (request rate, error rate) used by the admin rate-limit dashboard.",
            auth: true,
            params: { window: 15 },
            response: {
              metrics: {
                requestRate: 85,
                errorRate: 1.2,
                windowMinutes: 15,
              },
            },
          },
          {
            method: "GET",
            path: "/rate-limiting",
            description:
              "Detailed rate limit performance and current throttle states.",
            auth: true,

            params: {}, response: {
              activeRules: [
                { route: "/api/vps", limit: 60, window: 60, current: 15 },
              ],
            },
          },
          {
            method: "GET",
            path: "/config-validation",
            description: "Validate platform configuration and environment variables.",

            params: {}, auth: true,
            response: {
              valid: true,
              checks: [{ name: "database", status: "ok" }, { name: "redis", status: "ok" }],
            },
          },
          {
            method: "GET",
            path: "/uptime",
            description: "Get Better Stack uptime monitor statuses, active incidents, and status reports (5-minute cache).",
            auth: false,
            params: {},
            response: {
              success: true,
              configured: true,
              monitors: [{ id: "mon_001", name: "API", status: "operational" }],
              activeIncidents: [],
              incidentsHistory: [],
              statusReports: [],
            },
          },
          {
            method: "GET",
            path: "/organizations",
            description: "List up to 10 homepage-opted-in organizations. Unauthenticated callers always receive an empty array.",
            auth: false,
            params: {},
            response: {
              success: true,
              organizations: [{ name: "Acme Corp" }],
            },
          },
        ],
      },
      {
        title: "Theme",
        base: `${apiBase}/theme`,
        description: "Platform theme and branding configuration.",
        icon: <Palette className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "Get current theme configuration.",
            auth: false,
            params: {},
            response: {
              theme: {
                id: "default",
                name: "Default",
                colors: { primary: "#2563eb", accent: "#9333ea" },
              },
            },
          },
        ],
      },
      {
        title: "Contact",
        base: `${apiBase}/contact`,
        description: "Contact form submission and configuration.",
        icon: <Mail className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/config",
            description: "Get contact page configuration including available categories and methods.",
            auth: false,
            params: {},
            response: {
              config: {
                categories: [{ id: "sales", label: "Sales", enabled: true }],
                methods: { email: { enabled: true, address: "sales@example.com" } },
              },
            },
          },
          {
            method: "POST",
            path: "/",
            description: "Submit a contact form message.",
            auth: false,
            body: {
              name: "John Doe",
              email: "john@example.com",
              category: "sales",
              message: "I have a question about VPS hosting.",
            },
            response: {
              success: true,
              message: "Your message has been sent.",
            },
          },
        ],
      },
      {
        title: "Announcements",
        base: `${apiBase}/announcements`,
        description: "Public platform announcements scoped to the viewer's audience.",
        icon: <Zap className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "Get up to 10 active, in-schedule announcements. Audience is inferred from the caller's session (guest, authenticated, or admin).",
            auth: false,
            params: {},
            response: {
              success: true,
              announcements: [
                {
                  id: "ann_001",
                  title: "Scheduled Maintenance",
                  message: "Brief maintenance window on Sunday 2am UTC.",
                  type: "maintenance",
                  target_audience: "all",
                  is_dismissable: true,
                  priority: 10,
                },
              ],
            },
          },
        ],
      },
      {
        title: "FAQ & Updates",
        base: `${apiBase}/faq`,
        description: "Frequently asked questions and platform update announcements.",
        icon: <HelpCircle className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/categories",
            description: "Get FAQ categories for the public marketing site.",
            
            
            params: {}, auth: false,
            response: {
              categories: [
                { id: "cat_001", name: "General", displayOrder: 1, itemCount: 10 },
              ],
            },
          },
          {
            method: "GET",
            path: "/updates",
            description: "Get platform update changelog entries.",
            
            params: {}, auth: false,
            response: {
              updates: [
                { id: "update_001", title: "New VPS Features", content: "Added backup scheduling", displayOrder: 1 },
              ],
            },
          },
        ],
      },
      {
        title: "Pricing",
        base: `${apiBase}/pricing`,
        description: "Public pricing information for VPS plans and regions.",
        icon: <DollarSign className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "Get public pricing overview.",
            auth: false,
            params: {},
            response: {
              pricing: {
                startingAt: 4.99,
                currency: "USD",
                period: "monthly",
              },
            },
          },
          {
            method: "GET",
            path: "/public-regions",
            description: "List admin-enabled VPS datacenter regions for public marketing pages.",
            params: {}, auth: false,
            response: {
              success: true,
              regions: [
                {
                  id: "us-east",
                  label: "Newark, NJ",
                  country: "US",
                  status: "ok",
                  site_type: "core",
                  capabilities: ["Block Storage", "Backups"],
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/category-mappings",
            description: "Get enabled category mappings for white-label display on public pages.",
            auth: false,
            params: {},
            response: {
              success: true,
              mappings: [
                {
                  original_category: "nanode",
                  custom_name: "Basic VPS",
                  custom_description: "Entry-level plans perfect for testing and development",
                  display_order: 1,
                },
                {
                  original_category: "standard",
                  custom_name: "Standard VPS",
                  custom_description: "Balanced performance and value for most workloads",
                  display_order: 2,
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/vps",
            description: "Get public VPS pricing information.",
            params: {}, auth: false,
            response: {
              plans: [
                { id: "g6-standard-1", label: "Nanode 1GB", price: { monthly: 4.99 } },
              ],
            },
          },
          {
            method: "GET",
            path: "/hosting",
            description:
              "Get public Enhance hosting plan pricing. Returns { enabled: false, plans: [] } when hosting is disabled.",
            auth: false,
            params: {},
            response: {
              enabled: true,
              plans: [
                {
                  id: "plan_starter",
                  enhance_plan_id: "enh_plan_1",
                  name: "Starter Hosting",
                  description: "Single-site hosting.",
                  features: { databases: 1, email: true },
                  service_type: "shared",
                  price_monthly: 9.99,
                },
              ],
            },
          },
        ],
      },
      {
        title: "Documentation",
        base: `${apiBase}/documentation`,
        description: "Public documentation articles and categories.",
        icon: <BookOpen className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/categories",
            description: "Get all public documentation categories.",
            auth: false,
            params: {},
            response: {
              categories: [
                { id: "cat_001", name: "Getting Started", slug: "getting-started", articleCount: 5 },
              ],
            },
          },
          {
            method: "GET",
            path: "/categories/:slug",
            description: "Get a specific documentation category by slug with articles.",
            
            params: {}, auth: false,
            response: {
              category: {
                id: "cat_001",
                name: "Getting Started",
                slug: "getting-started",
                articles: [{ id: "art_001", title: "Quick Start", slug: "quick-start" }],
              },
            },
          },
          {
            method: "GET",
            path: "/articles/:slug",
            description: "Get a specific documentation article by slug.",
            
            params: {}, auth: false,
            response: {
              article: {
                id: "art_001",
                title: "Quick Start",
                slug: "quick-start",
                content: "Full article content...",
                files: [{ id: "file_001", filename: "screenshot.png" }],
              },
            },
          },
          {
            method: "GET",
            path: "/files/:id",
            description: "Download a documentation file attachment.",
            
            params: {}, auth: false,
            response: {
              contentType: "image/png",
              body: "<binary stream>",
            },
          },
        ],
      },
      {
        title: "Admin Egress Management",
        base: `${apiBase}/egress/admin`,
        description: "Admin egress billing management, credit overrides, and billing run operations.",
        icon: <Server className="h-4 w-4" />,
        endpoints: [
          {
            method: "POST",
            path: "/billing/run",
            description: "Manually trigger hourly egress billing run for all organizations.",
            
            body: {}, auth: true,
            response: {
              success: true,
              processed: 45,
              totalCharged: 125.50,
            },
          },
          {
            method: "GET",
            path: "/credits/:orgId/balance",
            description: "Get egress credit balance for a specific organization.",
            
            params: {}, auth: true,
            response: {
              organizationId: "org_001",
              balance: 500,
              used: 125.5,
              remaining: 374.5,
              unit: "GB",
            },
          },
          {
            method: "POST",
            path: "/credits/:orgId",
            description: "Add egress credits to an organization (admin adjustment).",
            auth: true,
            body: { amount: 100, reason: "Compensation" },
            response: {
              success: true,
              newBalance: 600,
            },
          },
          {
            method: "DELETE",
            path: "/credits/:orgId",
            description: "Remove egress credits from an organization.",
            auth: true,
            body: { amount: 50, reason: "Correction" },
            response: {
              success: true,
              newBalance: 550,
            },
          },
          {
            method: "GET",
            path: "/settings/packs",
            description: "Get configured egress credit packs for purchase.",
            
            params: {}, auth: true,
            response: {
              packs: [
                { id: "pack_100gb", name: "100GB", amount: 100, price: 10, pricePerGB: 0.10 },
              ],
            },
          },
          {
            method: "PUT",
            path: "/settings/packs",
            description: "Update egress credit pack configuration.",
            auth: true,
            body: { packs: [{ id: "pack_100gb", gb: 100, price: 9.50, isPopular: true }] },
            response: {
              success: true,
              message: "Credit pack configuration updated",
              data: {
                packs: [{ id: "pack_100gb", gb: 100, price: 9.50, isPopular: true }],
                warningThresholdGb: 10,
              },
            },
          },
        ],
      },
      {
        title: "Admin Activity Log",
        base: `${apiBase}/admin/activity`,
        description: "Admin-only global activity log with filtering, CSV export, and summary statistics.",
        icon: <Activity className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "List all platform activity logs with optional filters. Returns paginated results with org name and user role.",
            auth: true,
            params: {
              organization_id: "org_001",
              user_id: "user_123",
              event_type: "vps.created",
              entity_type: "vps",
              status: "success",
              from: "2026-01-01T00:00:00Z",
              to: "2026-12-31T23:59:59Z",
              limit: 10,
              offset: 0,
            },
            response: {
              logs: [
                {
                  id: "log_001",
                  user_id: "user_123",
                  organization_id: "org_001",
                  organization_name: "Acme Corp",
                  event_type: "vps.created",
                  entity_type: "vps",
                  entity_id: "vps_456",
                  message: "VPS created",
                  status: "success",
                  ip_address: "1.2.3.4",
                  created_at: "2026-01-15T10:00:00Z",
                },
              ],
              total: 1,
              limit: 10,
              offset: 0,
            },
          },
          {
            method: "GET",
            path: "/export",
            description: "Export activity logs as a CSV file (max 10,000 rows). Supports the same filters as GET /.",
            auth: true,
            params: {
              organization_id: "org_001",
              from: "2026-01-01T00:00:00Z",
              to: "2026-12-31T23:59:59Z",
            },
            response: { note: "Returns CSV file download (Content-Type: text/csv)" },
          },
          {
            method: "GET",
            path: "/summary",
            description: "Get aggregated activity statistics: totals by event type, entity type, status, and hourly breakdown.",
            auth: true,
            params: {
              from: "2026-01-01T00:00:00Z",
              to: "2026-12-31T23:59:59Z",
            },
            response: {
              byEventType: [{ event_type: "vps.created", count: 42 }],
              byEntityType: [{ entity_type: "vps", count: 80 }],
              byStatus: [{ status: "success", count: 120 }],
              byHour: [{ hour: "2026-01-15T10:00:00Z", count: 5 }],
              total: 130,
            },
          },
        ],
      },
      {
        title: "Admin Announcements",
        base: `${apiBase}/admin/announcements`,
        description: "Admin CRUD for platform announcements displayed on the public banner and dashboard.",
        icon: <Zap className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description: "List all announcements with optional type and active filters.",
            auth: true,
            params: { type: "maintenance", is_active: true },
            response: {
              success: true,
              announcements: [
                {
                  id: "ann_001",
                  title: "Scheduled Maintenance",
                  message: "Brief outage 2am UTC",
                  type: "maintenance",
                  is_active: true,
                  start_time: "2026-06-01T02:00:00Z",
                  end_time: "2026-06-01T04:00:00Z",
                  created_at: "2026-05-25T00:00:00Z",
                },
              ],
            },
          },
          {
            method: "GET",
            path: "/:id",
            description: "Get a single announcement by ID.",
            auth: true,
            params: {},
            response: {
              success: true,
              announcement: {
                id: "ann_001",
                title: "Scheduled Maintenance",
                message: "Brief outage 2am UTC",
                type: "maintenance",
                is_active: true,
              },
            },
          },
          {
            method: "POST",
            path: "/",
            description: "Create a new platform announcement.",
            auth: true,
            body: {
              title: "Scheduled Maintenance",
              message: "Brief outage 2am UTC on June 1st.",
              type: "maintenance",
              is_active: true,
              start_time: "2026-06-01T02:00:00Z",
              end_time: "2026-06-01T04:00:00Z",
              target_audience: "all",
              priority: 1,
            },
            response: {
              success: true,
              announcement: { id: "ann_001", title: "Scheduled Maintenance" },
            },
          },
          {
            method: "PUT",
            path: "/:id",
            description: "Update an existing announcement.",
            auth: true,
            body: {
              title: "Updated Maintenance Window",
              is_active: false,
            },
            response: {
              success: true,
              announcement: { id: "ann_001", title: "Updated Maintenance Window", is_active: false },
            },
          },
          {
            method: "DELETE",
            path: "/:id",
            description: "Delete an announcement permanently.",
            auth: true,
            body: {},
            response: { success: true, message: "Announcement deleted" },
          },
        ],
      },
      {
        title: "Admin Networking",
        base: `${apiBase}/admin/networking`,
        description: "Admin tools for IP management, IPv6, VLANs, firewall rules, and firewall templates.",
        icon: <Network className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/rdns-config",
            description:
              "Return the platform reverse-DNS base domain from networking_config (falls back to the RDNS_BASE_DOMAIN env var if unset).",
            auth: true,
            params: {},
            response: {
              config: { id: "net_1", rdns_base_domain: "example.sky.network" },
            },
          },
          {
            method: "PUT",
            path: "/rdns-config",
            description: "Set the platform reverse-DNS base domain (3-255 chars, required).",
            auth: true,
            body: { rdns_base_domain: "example.sky.network" },
            response: {
              config: {
                id: "net_1",
                rdns_base_domain: "example.sky.network",
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-10-26T10:00:00Z",
              },
            },
          },
          {
            method: "GET",
            path: "/ips",
            description: "List all IP addresses across all VPS instances. Filters by region and instance ID.",
            auth: true,
            params: { region: "us-east", instanceId: "vps_123" },
            response: {
              ips: [
                { address: "203.0.113.10", type: "ipv4", region: "us-east", instanceId: "vps_123", rdns: "203-0-113-10.example.com" },
              ],
            },
          },
          {
            method: "GET",
            path: "/ips/:address",
            description: "Get details for a specific IP address including rDNS.",
            auth: true,
            params: {},
            response: {
              ip: { address: "203.0.113.10", type: "ipv4", rdns: "203-0-113-10.example.com", instanceId: "vps_123" },
            },
          },
          {
            method: "POST",
            path: "/ips",
            description: "Allocate a new IP address for a VPS instance.",
            auth: true,
            body: { instanceId: "vps_123", type: "ipv4", region: "us-east" },
            response: {
              success: true,
              ip: { address: "203.0.113.11", type: "ipv4", instanceId: "vps_123" },
            },
          },
          {
            method: "DELETE",
            path: "/ips/:instanceId/:address",
            description: "Remove an IP address from a VPS instance.",
            auth: true,
            body: {},
            response: { success: true, message: "IP address removed" },
          },
          {
            method: "POST",
            path: "/ips/assign",
            description: "Assign an existing IP to a VPS instance.",
            auth: true,
            body: { address: "203.0.113.10", instanceId: "vps_456" },
            response: { success: true, message: "IP assigned" },
          },
          {
            method: "POST",
            path: "/ips/share",
            description: "Configure IP sharing between VPS instances.",
            auth: true,
            body: { address: "203.0.113.10", sourceInstanceId: "vps_123", targetInstanceId: "vps_456" },
            response: { success: true, message: "IP sharing configured" },
          },
          {
            method: "PUT",
            path: "/ips/:address/rdns",
            description: "Update reverse DNS (rDNS) for an IP address.",
            auth: true,
            body: { rdns: "my-server.example.com" },
            response: { success: true, ip: { address: "203.0.113.10", rdns: "my-server.example.com" } },
          },
          {
            method: "GET",
            path: "/ipv6/pools",
            description: "List all IPv6 address pools.",
            auth: true,
            params: {},
            response: {
              pools: [{ range: "2001:db8::/56", region: "us-east", instanceId: "vps_123" }],
            },
          },
          {
            method: "GET",
            path: "/ipv6/ranges",
            description: "List all IPv6 ranges across the platform.",
            auth: true,
            params: {},
            response: {
              ranges: [{ range: "2001:db8::/56", region: "us-east", instanceId: "vps_123" }],
            },
          },
          {
            method: "POST",
            path: "/ipv6/ranges",
            description: "Allocate a new IPv6 range for a VPS instance.",
            auth: true,
            body: { instanceId: "vps_123", region: "us-east" },
            response: {
              success: true,
              range: { range: "2001:db8:1::/56", instanceId: "vps_123" },
            },
          },
          {
            method: "DELETE",
            path: "/ipv6/ranges/:range",
            description: "Remove an IPv6 range.",
            auth: true,
            body: {},
            response: { success: true, message: "IPv6 range removed" },
          },
          {
            method: "GET",
            path: "/ipv6/range-rdns-records",
            description: "List custom IPv6 rDNS records within a specific range. Requires range and prefix query params.",
            auth: true,
            params: { range: "2001:db8::/56", prefix: 56 },
            response: {
              success: true,
              data: {
                records: [{ address: "2001:db8::1", rdns: "my-server.example.com" }],
                vpsInstances: [{ id: "vps_123", label: "my-server" }],
              },
            },
          },
          {
            method: "POST",
            path: "/ipv6/range-rdns",
            description: "Set or clear reverse DNS for an IPv6 address within a panel-managed range.",
            auth: true,
            body: { range: "2001:db8::/56", prefix: 56, address: "2001:db8::1", rdns: "my-server.example.com" },
            response: {
              success: true,
              record: { address: "2001:db8::1", rdns: "my-server.example.com" },
            },
          },
          {
            method: "GET",
            path: "/vlans",
            description: "List all VLANs across the platform.",
            auth: true,
            params: {},
            response: {
              vlans: [{ label: "vlan-prod", region: "us-east", instanceCount: 3 }],
            },
          },
          {
            method: "DELETE",
            path: "/vlans/:regionId/:label",
            description: "Delete a VLAN from a specific region.",
            auth: true,
            body: {},
            response: { success: true, message: "VLAN deleted" },
          },
          {
            method: "GET",
            path: "/firewalls",
            description: "List all firewalls.",
            auth: true,
            params: {},
            response: {
              firewalls: [{ id: "fw_001", label: "Default Firewall", status: "enabled", instanceCount: 5 }],
            },
          },
          {
            method: "POST",
            path: "/firewalls",
            description: "Create a new firewall.",
            auth: true,
            body: {
              label: "My Firewall",
              rules: {
                inbound_policy: "DROP",
                outbound_policy: "ACCEPT",
                inbound: [{ action: "ACCEPT", protocol: "TCP", ports: "22", addresses: { ipv4: ["0.0.0.0/0"] } }],
              },
            },
            response: {
              success: true,
              firewall: { id: "fw_001", label: "My Firewall", status: "enabled" },
            },
          },
          {
            method: "GET",
            path: "/firewalls/:id",
            description: "Get full details of a firewall.",
            auth: true,
            params: {},
            response: {
              firewall: { id: "fw_001", label: "My Firewall", status: "enabled", rules: { inbound: [], outbound: [] } },
            },
          },
          {
            method: "PUT",
            path: "/firewalls/:id",
            description: "Update a firewall's label or status.",
            auth: true,
            body: { label: "Updated Firewall", status: "disabled" },
            response: {
              success: true,
              firewall: { id: "fw_001", label: "Updated Firewall", status: "disabled" },
            },
          },
          {
            method: "DELETE",
            path: "/firewalls/:id",
            description: "Delete a firewall.",
            auth: true,
            body: {},
            response: { success: true, message: "Firewall deleted" },
          },
          {
            method: "GET",
            path: "/firewalls/:id/rules",
            description: "Get inbound and outbound rules for a firewall.",
            auth: true,
            params: {},
            response: {
              rules: {
                inbound_policy: "DROP",
                outbound_policy: "ACCEPT",
                inbound: [{ action: "ACCEPT", protocol: "TCP", ports: "22" }],
                outbound: [],
              },
            },
          },
          {
            method: "PUT",
            path: "/firewalls/:id/rules",
            description: "Replace all rules for a firewall.",
            auth: true,
            body: {
              inbound_policy: "DROP",
              outbound_policy: "ACCEPT",
              inbound: [{ action: "ACCEPT", protocol: "TCP", ports: "443", addresses: { ipv4: ["0.0.0.0/0"] } }],
              outbound: [],
            },
            response: { success: true, rules: { inbound: [], outbound: [] } },
          },
          {
            method: "GET",
            path: "/firewalls/:id/devices",
            description: "List VPS instances attached to a firewall.",
            auth: true,
            params: {},
            response: {
              devices: [{ id: "vps_123", label: "my-server", entity_type: "linode" }],
            },
          },
          {
            method: "POST",
            path: "/firewalls/:id/devices",
            description: "Attach a VPS instance to a firewall.",
            auth: true,
            body: { instanceId: "vps_123" },
            response: { success: true, message: "Device attached to firewall" },
          },
          {
            method: "DELETE",
            path: "/firewalls/:id/devices/:deviceId",
            description: "Detach a VPS instance from a firewall.",
            auth: true,
            body: {},
            response: { success: true, message: "Device detached from firewall" },
          },
          {
            method: "GET",
            path: "/firewalls/:id/history",
            description: "Get audit history for a firewall showing rule changes.",
            auth: true,
            params: {},
            response: {
              history: [
                { id: "hist_001", action: "rules_updated", user: "admin@example.com", timestamp: "2026-01-10T14:00:00Z" },
              ],
            },
          },
          {
            method: "GET",
            path: "/firewall-settings",
            description: "Get global firewall default settings.",
            auth: true,
            params: {},
            response: {
              settings: { defaultInboundPolicy: "DROP", defaultOutboundPolicy: "ACCEPT", autoAttachEnabled: false },
            },
          },
          {
            method: "PUT",
            path: "/firewall-settings",
            description: "Update global firewall default settings.",
            auth: true,
            body: { defaultInboundPolicy: "DROP", defaultOutboundPolicy: "ACCEPT", autoAttachEnabled: true },
            response: {
              success: true,
              settings: { defaultInboundPolicy: "DROP", defaultOutboundPolicy: "ACCEPT", autoAttachEnabled: true },
            },
          },
          {
            method: "GET",
            path: "/firewall-templates",
            description: "List all available firewall rule templates.",
            auth: true,
            params: {},
            response: {
              templates: [{ slug: "web-server", name: "Web Server", description: "HTTP/HTTPS + SSH" }],
            },
          },
          {
            method: "GET",
            path: "/firewall-templates/:slug",
            description: "Get a firewall template by slug including its pre-built rules.",
            auth: true,
            params: {},
            response: {
              template: {
                slug: "web-server",
                name: "Web Server",
                rules: { inbound: [{ action: "ACCEPT", protocol: "TCP", ports: "80,443" }], outbound: [] },
              },
            },
          },
        ],
      },
      {
        title: "Changelog",
        base: `${apiBase}/changelog`,
        description:
          "Public AI-enriched changelog entries derived from repository commit history. Anonymous — no auth required.",
        icon: <FileText className="h-4 w-4" />,
        endpoints: [
          {
            method: "GET",
            path: "/",
            description:
              "Return recent changelog entries (default limit 20, clamped 1–100). Reads pre-computed DB rows and falls back to a live GitHub fetch if the table is empty.",
            auth: false,
            params: { limit: 20 },
            response: {
              entries: [
                {
                  id: "cl_001",
                  sha: "5b35911",
                  title: "Restyle TerminalPanel to plain Card header",
                  summary: "Drop terminal chrome from the VPS terminal panel.",
                  summarySource: "ai",
                  committedAt: "2026-07-19T17:00:00Z",
                  url: "https://github.com/example/skypanelv2/commit/5b35911",
                },
              ],
              generated: true,
            },
          },
        ],
      },
];
