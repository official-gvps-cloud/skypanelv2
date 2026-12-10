import { describe, expect, it } from "vitest";

import {
  isUnderStagingSuffix,
  mappingDomainId,
  mappingDomainName,
  normalizeCustomerHostname,
} from "../../api/lib/hostingCustomerDomain.js";

describe("normalizeCustomerHostname", () => {
  it("accepts a dotted customer domain", () => {
    expect(normalizeCustomerHostname("  Example.COM. ")).toEqual({
      ok: true,
      hostname: "example.com",
    });
  });

  it("rejects a single label", () => {
    expect(normalizeCustomerHostname("mysite").ok).toBe(false);
  });

  it("rejects empty input", () => {
    expect(normalizeCustomerHostname("").ok).toBe(false);
  });
});

describe("isUnderStagingSuffix", () => {
  it("matches the suffix and nested labels", () => {
    expect(isUnderStagingSuffix("staging.cp.gvps.cloud", "staging.cp.gvps.cloud")).toBe(true);
    expect(isUnderStagingSuffix("mysite.staging.cp.gvps.cloud", "staging.cp.gvps.cloud")).toBe(true);
    expect(isUnderStagingSuffix("example.com", "staging.cp.gvps.cloud")).toBe(false);
  });
});

describe("mapping helpers", () => {
  it("reads Enhance id and domain fields", () => {
    expect(mappingDomainId({ domainId: "abc" })).toBe("abc");
    expect(mappingDomainName({ name: "Example.COM" })).toBe("example.com");
  });
});
