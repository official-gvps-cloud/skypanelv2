import { describe, expect, it } from "vitest";

import {
  allocateStagingSubdomain,
  isStagingCandidateTaken,
} from "../../api/lib/stagingSubdomain.js";

describe("allocateStagingSubdomain", () => {
  it("retries when the website search hits and accepts the first miss", async () => {
    const rejected = new Set<string>();
    let n = 0;
    const result = await allocateStagingSubdomain({
      suffix: "staging.cp.gvps.cloud",
      nextInt: (max) => {
        n += 1;
        return n % max;
      },
      isTaken: async (fqdn) => {
        if (rejected.size === 0) {
          rejected.add(fqdn);
          return true;
        }
        return rejected.has(fqdn);
      },
    });

    expect(rejected.size).toBe(1);
    expect(result).not.toBeNull();
    expect(result!.domain).not.toBe([...rejected][0]);
    expect(result!.label).toMatch(/^s[a-z0-9]{10}$/);
    expect(result!.domain).toBe(`${result!.label}.staging.cp.gvps.cloud`);
  });

  it("returns null when every candidate is taken", async () => {
    const result = await allocateStagingSubdomain({
      suffix: "staging.cp.gvps.cloud",
      maxAttempts: 3,
      nextInt: () => 0,
      isTaken: async () => true,
    });
    expect(result).toBeNull();
  });
});

describe("isStagingCandidateTaken", () => {
  const fqdn = "sa1b2c3d4e5.staging.cp.gvps.cloud";

  it("treats an exact website match as taken and ignores prohibited", () => {
    expect(
      isStagingCandidateTaken({
        domainCheckStatus: "prohibited",
        websiteDomains: [fqdn],
        fqdn,
        reservedLocally: false,
      }),
    ).toBe(true);

    expect(
      isStagingCandidateTaken({
        domainCheckStatus: "prohibited",
        websiteDomains: ["other.staging.cp.gvps.cloud"],
        fqdn,
        reservedLocally: false,
      }),
    ).toBe(false);
  });

  it("treats in-use domain checks and local reservations as taken", () => {
    expect(
      isStagingCandidateTaken({
        domainCheckStatus: "inUseAnotherOrg",
        websiteDomains: [],
        fqdn,
        reservedLocally: false,
      }),
    ).toBe(true);
    expect(
      isStagingCandidateTaken({
        domainCheckStatus: "notInUse",
        websiteDomains: [],
        fqdn,
        reservedLocally: true,
      }),
    ).toBe(true);
  });
});
