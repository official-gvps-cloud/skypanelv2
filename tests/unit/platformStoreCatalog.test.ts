/**
 * Every built-in catalog entry must actually deploy cleanly: valid YAML, a
 * resolvable web service, and every required/generated env var wired into
 * the compose file. This is the gate that stops a broken template from
 * shipping — see api/lib/platformCompose.ts#inspectComposeTemplate.
 */
import { describe, expect, it } from "vitest";
import {
  PLATFORM_STORE_CATALOG,
  PLATFORM_STORE_CATALOG_ALL,
} from "../../api/lib/platformStoreCatalog.js";
import { inspectComposeTemplate } from "../../api/lib/platformCompose.js";

describe("platform store catalog", () => {
  it("has unique slugs across compose templates", () => {
    const slugs = PLATFORM_STORE_CATALOG_ALL.map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(PLATFORM_STORE_CATALOG_ALL).toEqual(PLATFORM_STORE_CATALOG);
  });

  it("ships a broad catalog (30+ compose templates)", () => {
    expect(PLATFORM_STORE_CATALOG.length).toBeGreaterThanOrEqual(30);
  });

  it("does not ship competitor server-panel stacks", () => {
    const slugs = PLATFORM_STORE_CATALOG.map((e) => e.slug);
    expect(slugs).not.toContain("easypanel");
    expect(slugs).not.toContain("dokploy");
    expect(slugs).not.toContain("coolify");
    expect(slugs).not.toContain("caprover");
    expect(PLATFORM_STORE_CATALOG.every((e) => e.installType === "compose")).toBe(true);
  });

  for (const entry of PLATFORM_STORE_CATALOG) {
    describe(entry.slug, () => {
      it("declares core fields", () => {
        expect(entry.installType).toBe("compose");
        expect(entry.name).toBeTruthy();
        expect(entry.category).toBeTruthy();
        expect(entry.minRamMb).toBeGreaterThan(0);
        expect(entry.composeYaml).toBeTruthy();
      });

      it("resolves a web service and every required/generated env var is referenced", () => {
        const result = inspectComposeTemplate({
          composeYaml: entry.composeYaml!,
          webService: entry.webService,
          webPort: entry.webPort,
          extraPorts: entry.extraPorts,
          envSchema: entry.envSchema,
        });
        expect(result.webService).toBeTruthy();
        expect(result.webPort).toBeGreaterThan(0);
        expect(result.extraPorts.length).toBeGreaterThan(0);
        expect(result.extraPorts[0]).toMatchObject({
          service: result.webService,
          target: result.webPort,
        });
      });

      it("has no duplicate env var names", () => {
        const names = entry.envSchema.map((f) => f.name);
        expect(new Set(names).size).toBe(names.length);
      });
    });
  }

  it("persists catalog data under ./data bind mounts, not named volumes", () => {
    for (const entry of PLATFORM_STORE_CATALOG) {
      const yaml = entry.composeYaml || "";
      expect(yaml).not.toMatch(/^volumes:/m);
      expect(yaml).not.toMatch(/^\s+- (?!\.\/|\/)[A-Za-z0-9_]+:\//m);
    }
    const withBinds = PLATFORM_STORE_CATALOG.filter((e) => (e.composeYaml || "").includes("./data/"));
    expect(withBinds.length).toBeGreaterThanOrEqual(30);
    for (const entry of withBinds) {
      expect(entry.version).toBeGreaterThanOrEqual(2);
    }
  });

  it("n8n skips the owner wizard via env and pins a known-good image", () => {
    const n8n = PLATFORM_STORE_CATALOG.find((e) => e.slug === "n8n");
    expect(n8n?.version).toBe(2);
    expect(n8n?.composeYaml).toContain("n8nio/n8n:2.17.0");
    expect(n8n?.composeYaml).toContain("N8N_INSTANCE_OWNER_MANAGED_BY_ENV");
    expect(n8n?.envSchema.map((f) => f.name)).toEqual([
      "N8N_ENCRYPTION_KEY",
      "N8N_OWNER_EMAIL",
      "N8N_OWNER_FIRST_NAME",
      "N8N_OWNER_LAST_NAME",
      "N8N_OWNER_PASSWORD",
    ]);
  });

  it("derives public URLs instead of asking the customer to type one", () => {
    const derived: Record<string, string> = {
      ghost: "GHOST_URL",
      typebot: "NEXTAUTH_URL",
      calcom: "NEXT_PUBLIC_WEBAPP_URL",
      plausible: "BASE_URL",
      rocketchat: "ROOT_URL",
    };
    for (const [slug, name] of Object.entries(derived)) {
      const entry = PLATFORM_STORE_CATALOG.find((e) => e.slug === slug);
      expect(entry?.version).toBe(3);
      const field = entry?.envSchema.find((f) => f.name === name);
      expect(field).toMatchObject({ derive: "app_url" });
      expect(field?.required).toBeFalsy();
    }
    for (const entry of PLATFORM_STORE_CATALOG) {
      for (const field of entry.envSchema) {
        expect(field.required && /public url/i.test(field.label)).toBeFalsy();
      }
    }
  });

  it("derives HOMEPAGE_ALLOWED_HOSTS as the app host so host validation passes", () => {
    const homepage = PLATFORM_STORE_CATALOG.find((e) => e.slug === "homepage");
    expect(homepage?.version).toBe(3);
    const field = homepage?.envSchema.find((f) => f.name === "HOMEPAGE_ALLOWED_HOSTS");
    expect(field).toMatchObject({ derive: "app_host" });
    expect(field?.required).toBeFalsy();
    expect(homepage?.composeYaml).toContain("HOMEPAGE_ALLOWED_HOSTS: ${HOMEPAGE_ALLOWED_HOSTS}");
  });

  it("MinIO declares console + API extra ports", () => {
    const minio = PLATFORM_STORE_CATALOG.find((e) => e.slug === "minio");
    expect(minio?.webPort).toBe(9001);
    expect(minio?.extraPorts?.map((p) => p.target).sort()).toEqual([9000, 9001]);
  });

});
