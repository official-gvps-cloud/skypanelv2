/**
 * /api-docs is the customer programmable API for everyone — including
 * admins, who are also customers. Admin, CMS, auth/session, and
 * dashboard-only compute writes must never appear.
 */
import { describe, expect, it } from "vitest";
import {
  absoluteDocPath,
  buildBaseSections,
  buildCurlCommand,
  routeRequiresOrganization,
  syncSectionsWithActiveRoutes,
  type SectionDefinition,
} from "@/lib/apiDocsShared";

const API_BASE = "https://gvps.cloud/api";
const COMPUTE_BASES = [
  "/api/vps",
  "/api/platform",
  "/api/reserved-ips",
  "/api/firewalls",
];

const INTERNAL_SECTION_TITLES = [
  "Authentication & Profile",
  "Site Status",
  "Blog",
  "Platform Health",
  "Theme",
  "Contact",
  "Announcements",
  "FAQ & Updates",
  "Pricing",
  "Documentation",
  "Changelog",
  "Personal Notes",
  "Notifications",
  "Activities Feed",
];

const isComputeBase = (pathname: string) =>
  COMPUTE_BASES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

function serializedCatalog(sections: SectionDefinition[]): string {
  return sections
    .map(
      (s) =>
        `${s.title}\n${s.endpoints.map((e) => `${e.method} ${absoluteDocPath(s.base, e.path)}`).join("\n")}`,
    )
    .join("\n\n");
}

describe("api docs surface is the client programmable API", () => {
  const sections = syncSectionsWithActiveRoutes(
    buildBaseSections(API_BASE),
    API_BASE,
  );
  const allEndpoints = sections.flatMap((section) =>
    section.endpoints.map((e) => ({
      section: section.title,
      e,
      abs: absoluteDocPath(section.base, e.path),
    })),
  );

  it("is identical regardless of role — sync has no admin branch", () => {
    const again = syncSectionsWithActiveRoutes(
      buildBaseSections(API_BASE),
      API_BASE,
    );
    expect(serializedCatalog(again)).toBe(serializedCatalog(sections));
  });

  it("renders no dashboardOnly endpoint", () => {
    expect(allEndpoints.filter(({ e }) => e.dashboardOnly)).toEqual([]);
  });

  it("renders no non-GET under any compute base", () => {
    const leaks = allEndpoints.filter(
      ({ abs, e }) => isComputeBase(abs) && e.method !== "GET",
    );
    expect(leaks).toEqual([]);
  });

  it("keeps compute reads (GET)", () => {
    const reads = allEndpoints.filter(
      ({ abs, e }) => isComputeBase(abs) && e.method === "GET",
    );
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.some(({ abs }) => abs === "/api/vps")).toBe(true);
  });

  it("keeps hosting, billing, ssh-keys, support, and organizations", () => {
    const abs = allEndpoints.map(({ abs }) => abs);
    expect(abs.some((p) => p === "/api/hosting" || p.startsWith("/api/hosting/"))).toBe(
      true,
    );
    expect(abs.some((p) => p.startsWith("/api/payments") || p.startsWith("/api/invoices"))).toBe(
      true,
    );
    expect(abs.some((p) => p === "/api/ssh-keys" || p.startsWith("/api/ssh-keys/"))).toBe(
      true,
    );
    expect(abs.some((p) => p === "/api/support" || p.startsWith("/api/support/"))).toBe(
      true,
    );
    expect(
      abs.some((p) => p === "/api/organizations" || p.startsWith("/api/organizations/")),
    ).toBe(true);
  });

  it("never emits an empty section", () => {
    expect(sections.filter((s) => s.endpoints.length === 0)).toEqual([]);
  });

  it("has no /api/admin paths, Admin-titled sections, or admin-flagged endpoints", () => {
    expect(sections.filter((s) => s.title.startsWith("Admin "))).toEqual([]);
    expect(
      allEndpoints.filter(
        ({ abs }) => abs === "/api/admin" || abs.startsWith("/api/admin/"),
      ),
    ).toEqual([]);
    expect(allEndpoints.filter(({ e }) => e.admin)).toEqual([]);
    expect(allEndpoints.filter(({ abs }) => abs === "/api/organizations/all")).toEqual(
      [],
    );
  });

  it("has no auth/session, CMS, health, notes, or notification sections", () => {
    expect(
      sections.filter((s) => INTERNAL_SECTION_TITLES.includes(s.title)),
    ).toEqual([]);
    expect(
      allEndpoints.filter(
        ({ abs }) =>
          (abs === "/api/auth" || abs.startsWith("/api/auth/")) &&
          !(abs === "/api/auth/api-keys" || abs.startsWith("/api/auth/api-keys/")),
      ),
    ).toEqual([]);
    expect(
      allEndpoints.filter(
        ({ abs }) =>
          abs.startsWith("/api/blog") ||
          abs.startsWith("/api/theme") ||
          abs.startsWith("/api/health") ||
          abs.startsWith("/api/notes") ||
          abs.startsWith("/api/notifications") ||
          abs.startsWith("/api/activities"),
      ),
    ).toEqual([]);
  });

  it("marks every remaining endpoint client: true", () => {
    expect(allEndpoints.filter(({ e }) => e.client !== true)).toEqual([]);
  });
});

describe("api docs curl and org scoping", () => {
  it("emits X-API-Key instead of a Bearer token", () => {
    const curl = buildCurlCommand("https://gvps.cloud/api/vps", {
      method: "GET",
      path: "/",
      description: "List VPS",
      auth: true,
    });
    expect(curl).toContain("X-API-Key: sk_live_YOUR_API_KEY");
    expect(curl).not.toContain("Authorization: Bearer");
  });

  it("adds X-Organization-ID when the route is org-scoped", () => {
    const curl = buildCurlCommand(
      "https://gvps.cloud/api/vps",
      {
        method: "GET",
        path: "/:id",
        description: "Get VPS",
        auth: true,
        requiresOrganization: true,
      },
      { organizationId: "org_001" },
    );
    expect(curl).toContain("X-Organization-ID: org_001");
  });

  it("does not require an org header for key CRUD or org listing", () => {
    expect(routeRequiresOrganization("/api/organizations")).toBe(false);
    expect(routeRequiresOrganization("/api/api-keys")).toBe(false);
    expect(routeRequiresOrganization("/api/auth/api-keys/:id/rotate")).toBe(false);
    expect(routeRequiresOrganization("/api/vps")).toBe(true);
    expect(routeRequiresOrganization("/api/hosting/:id")).toBe(true);
  });
});
