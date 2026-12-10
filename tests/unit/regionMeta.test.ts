import { describe, expect, it } from "vitest";

import {
  continentForCountry,
  mapRegionCapabilities,
  regionCityName,
} from "../../src/lib/regionMeta";

describe("continentForCountry", () => {
  it("groups common datacenter countries", () => {
    expect(continentForCountry("US")).toBe("americas");
    expect(continentForCountry("de")).toBe("europe");
    expect(continentForCountry("SG")).toBe("asia_pacific");
  });

  it("falls back to other", () => {
    expect(continentForCountry("")).toBe("other");
    expect(continentForCountry("zz")).toBe("other");
  });
});

describe("mapRegionCapabilities", () => {
  it("keeps only SkyPanel-sold capabilities", () => {
    expect(
      mapRegionCapabilities([
        "Linodes",
        "Block Storage",
        "Kubernetes",
        "GPU Linodes",
        "Premium Plans",
        "Backups",
        "NodeBalancers",
      ]),
    ).toEqual(["volumes", "gpu", "premium", "backups"]);
  });

  it("drops unknown strings", () => {
    expect(mapRegionCapabilities(["Managed Databases"])).toEqual([]);
  });
});

describe("regionCityName", () => {
  it("uses the token before the first comma", () => {
    expect(regionCityName({ label: "Newark, NJ" })).toBe("Newark");
  });
});
