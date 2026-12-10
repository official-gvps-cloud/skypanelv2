import { describe, expect, it } from "vitest";

import {
  getRegionCoords,
  REGION_COORDINATES,
} from "../../src/lib/regionCoordinates";

describe("REGION_COORDINATES (Linode city pins)", () => {
  it("pins us-east on Newark, not Virginia", () => {
    const coords = getRegionCoords("us-east");
    expect(coords).toBeDefined();
    expect(coords!.lat).toBeGreaterThan(40);
    expect(coords!.lat).toBeLessThan(41.5);
    expect(coords!.lng).toBeLessThan(-73);
    expect(coords!.lng).toBeGreaterThan(-75);
  });

  it("pins ap-south on Singapore, not Mumbai", () => {
    const coords = getRegionCoords("ap-south");
    expect(coords).toBeDefined();
    expect(coords!.lat).toBeGreaterThan(1);
    expect(coords!.lat).toBeLessThan(2);
    expect(coords!.lng).toBeGreaterThan(103);
    expect(coords!.lng).toBeLessThan(105);
  });

  it("pins ap-southeast on Sydney, not Singapore", () => {
    const coords = getRegionCoords("ap-southeast");
    expect(coords).toBeDefined();
    expect(coords!.lat).toBeLessThan(-33);
    expect(coords!.lng).toBeGreaterThan(150);
  });

  it("pins ap-west on Mumbai", () => {
    const coords = getRegionCoords("ap-west");
    expect(coords).toBeDefined();
    expect(coords!.lat).toBeGreaterThan(18);
    expect(coords!.lat).toBeLessThan(20);
  });

  it("looks up ids case-insensitively", () => {
    expect(getRegionCoords("US-EAST")).toEqual(REGION_COORDINATES["us-east"]);
  });
});
