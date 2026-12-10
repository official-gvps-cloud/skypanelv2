import { describe, expect, it } from "vitest";

import {
  getKnownPreviewDomains,
  isPreviewDomain,
  normalizeDomainName,
  normalizeMappedEmailDomain,
} from "../../api/lib/hostingEmailDomains.js";

describe("normalizeDomainName", () => {
  it("lowercases, trims, and strips a trailing dot", () => {
    expect(normalizeDomainName("  Example.COM. ")).toBe("example.com");
  });
});

describe("getKnownPreviewDomains / isPreviewDomain", () => {
  it("treats the org staging suffix and nested preview server domains as preview", () => {
    const previewDomains = getKnownPreviewDomains(
      {
        appServerDomains: ["app.example.com"],
        previewDomains: ["preview.cp.example.net"],
        stagingHosts: { primary: "staging.cp.example.net" },
      },
      "staging.cp.gvps.cloud",
    );

    expect(previewDomains.has("staging.cp.gvps.cloud")).toBe(true);
    expect(previewDomains.has("preview.cp.example.net")).toBe(true);
    expect(previewDomains.has("staging.cp.example.net")).toBe(true);
    expect(previewDomains.has("app.example.com")).toBe(false);

    expect(isPreviewDomain("abc.staging.cp.gvps.cloud", previewDomains)).toBe(true);
    expect(isPreviewDomain("staging.cp.gvps.cloud", previewDomains)).toBe(true);
    expect(isPreviewDomain("mail.customer.com", previewDomains)).toBe(false);
  });

  it("treats empty domain names as preview/ineligible", () => {
    expect(isPreviewDomain("", new Set())).toBe(true);
  });
});

describe("normalizeMappedEmailDomain", () => {
  const stagingSuffix = new Set(["staging.cp.gvps.cloud"]);

  it("marks preview/staging/internal mapping kinds as ineligible", () => {
    for (const mappingKind of ["preview", "staging", "internal", "serverHostname", "server-hostname"]) {
      const result = normalizeMappedEmailDomain(
        { id: "d1", domain: "foo.customer.com", mappingKind },
        stagingSuffix,
      );
      expect(result.emailEligible).toBe(false);
    }
  });

  it("marks hostnames under the org staging suffix as ineligible even when mappingKind is primary", () => {
    const result = normalizeMappedEmailDomain(
      {
        id: "d2",
        domain: "site123.staging.cp.gvps.cloud",
        mappingKind: "primary",
      },
      stagingSuffix,
    );
    expect(result.emailEligible).toBe(false);
  });

  it("marks customer-owned primary, addon, and alias domains as eligible", () => {
    for (const mappingKind of ["primary", "addon", "alias", "subdomain"]) {
      const result = normalizeMappedEmailDomain(
        {
          id: `id-${mappingKind}`,
          domain: `${mappingKind}.customer.com`,
          mappingKind,
          is_primary: mappingKind === "primary",
        },
        stagingSuffix,
      );
      expect(result.emailEligible).toBe(true);
      expect(result.domain).toBe(`${mappingKind}.customer.com`);
    }
  });

  it("requires both id and domain name", () => {
    expect(
      normalizeMappedEmailDomain({ id: "", domain: "customer.com", mappingKind: "primary" }, stagingSuffix)
        .emailEligible,
    ).toBe(false);
    expect(
      normalizeMappedEmailDomain({ id: "d3", domain: "", mappingKind: "primary" }, stagingSuffix)
        .emailEligible,
    ).toBe(false);
  });
});
