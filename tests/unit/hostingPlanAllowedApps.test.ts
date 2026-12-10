import { describe, expect, it } from "vitest";

import {
  appKindFromPayload,
  parseHostingPlanFeatures,
  planAllowsApp,
} from "../../api/lib/hostingPlanAllowedApps.js";

describe("planAllowsApp", () => {
  it("allows all apps when allowedApps is unset / null", () => {
    expect(planAllowsApp({}, "wordpress")).toBe(true);
    expect(planAllowsApp({ allowedApps: null }, "joomla")).toBe(true);
    expect(planAllowsApp(undefined, "openclaw")).toBe(true);
    expect(planAllowsApp(null, "wordpress")).toBe(true);
  });

  it("restricts to the whitelist when allowedApps is an array", () => {
    const features = { allowedApps: ["wordpress", "openclaw"] };
    expect(planAllowsApp(features, "wordpress")).toBe(true);
    expect(planAllowsApp(features, "openclaw")).toBe(true);
    expect(planAllowsApp(features, "joomla")).toBe(false);
  });

  it("denies all apps when allowedApps is an empty array", () => {
    expect(planAllowsApp({ allowedApps: [] }, "wordpress")).toBe(false);
    expect(planAllowsApp({ allowedApps: [] }, "openclaw")).toBe(false);
  });

  it("matches app kinds case-insensitively", () => {
    const features = { allowedApps: ["WordPress"] };
    expect(planAllowsApp(features, "wordpress")).toBe(true);
    expect(planAllowsApp(features, "WORDPRESS")).toBe(true);
    expect(planAllowsApp({ allowedApps: ["wordpress"] }, "WordPress")).toBe(true);
  });

  it("rejects empty app kind when a whitelist is set", () => {
    expect(planAllowsApp({ allowedApps: ["wordpress"] }, "")).toBe(false);
  });
});

describe("parseHostingPlanFeatures", () => {
  it("parses JSON strings and objects", () => {
    expect(parseHostingPlanFeatures('{"allowedApps":["wordpress"]}')).toEqual({
      allowedApps: ["wordpress"],
    });
    expect(parseHostingPlanFeatures({ allowedApps: ["joomla"] })).toEqual({
      allowedApps: ["joomla"],
    });
  });

  it("returns {} for null / invalid input", () => {
    expect(parseHostingPlanFeatures(null)).toEqual({});
    expect(parseHostingPlanFeatures("not-json")).toEqual({});
    expect(parseHostingPlanFeatures(42)).toEqual({});
  });
});

describe("appKindFromPayload", () => {
  it("reads app or kind", () => {
    expect(appKindFromPayload({ app: "wordpress" })).toBe("wordpress");
    expect(appKindFromPayload({ kind: "openclaw" })).toBe("openclaw");
    expect(appKindFromPayload({})).toBe("");
  });
});
