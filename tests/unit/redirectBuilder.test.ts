import { describe, expect, it } from "vitest";
import {
  buildPresetDeleteItem,
  buildPresetUpdateItem,
  CANONICAL_PRESETS,
  chainSignature,
  compileRedirectChain,
  findPresetForChain,
  isPresetActive,
  isRedirectChain,
  isRedirectInputValid,
  normalizeSourcePath,
  renderChainSnippet,
  summarizeRedirectChain,
  type RewriteChain,
} from "../../src/pages/hosting-detail/web-tab/redirectBuilder";

describe("normalizeSourcePath", () => {
  it("strips slashes, anchors, and optional-trailing-slash regex furniture", () => {
    expect(normalizeSourcePath("old-page")).toBe("old-page");
    expect(normalizeSourcePath("/old-page/")).toBe("old-page");
    expect(normalizeSourcePath("^old-page/?$")).toBe("old-page");
    expect(normalizeSourcePath("  ^/old-folder/$  ")).toBe("old-folder");
  });
});

describe("isRedirectInputValid", () => {
  it("requires both source and target", () => {
    expect(isRedirectInputValid({ sourceType: "page", sourcePath: "old", target: "", kind: "permanent", keepSubpath: false })).toBe(false);
    expect(isRedirectInputValid({ sourceType: "page", sourcePath: "", target: "/new", kind: "permanent", keepSubpath: false })).toBe(false);
    expect(isRedirectInputValid({ sourceType: "page", sourcePath: "old", target: "/new", kind: "permanent", keepSubpath: false })).toBe(true);
  });

  it("accepts pasted regex as a valid source", () => {
    expect(isRedirectInputValid({ sourceType: "page", sourcePath: "^old/?$", target: "/new", kind: "permanent", keepSubpath: false })).toBe(true);
  });
});

describe("compileRedirectChain — single page", () => {
  it("escapes special characters and appends R=301", () => {
    const core = compileRedirectChain({ sourceType: "page", sourcePath: "old-page", target: "/new-path/", kind: "permanent", keepSubpath: false });
    expect(core).toEqual({
      conds: [],
      rule: { pattern: "^old\\-page/?$", substitution: "/new-path/", flags: ["L", "R=301"] },
    });
  });

  it("uses R=302 for temporary redirects", () => {
    const core = compileRedirectChain({ sourceType: "page", sourcePath: "old", target: "https://example.com/x", kind: "temporary", keepSubpath: false });
    expect(core?.rule.flags).toEqual(["L", "R=302"]);
    expect(core?.rule.substitution).toBe("https://example.com/x");
  });
});

describe("compileRedirectChain — folder", () => {
  it("captures the subpath and re-appends it to a site-path target", () => {
    const core = compileRedirectChain({ sourceType: "folder", sourcePath: "old-folder", target: "/new/", kind: "permanent", keepSubpath: true });
    expect(core).toEqual({
      conds: [],
      rule: { pattern: "^old\\-folder/(.*)$", substitution: "/new/$1", flags: ["L", "R=301"] },
    });
  });

  it("supports subpath capture with external targets", () => {
    const core = compileRedirectChain({ sourceType: "folder", sourcePath: "blog", target: "https://blog.example.com/", kind: "permanent", keepSubpath: true });
    expect(core?.rule.substitution).toBe("https://blog.example.com/$1");
  });

  it("redirects only the folder itself when keepSubpath is off", () => {
    const core = compileRedirectChain({ sourceType: "folder", sourcePath: "old-folder", target: "/landing/", kind: "temporary", keepSubpath: false });
    expect(core).toEqual({
      conds: [],
      rule: { pattern: "^old\\-folder/?$", substitution: "/landing/", flags: ["L", "R=302"] },
    });
  });

  it("returns null when inputs are missing", () => {
    expect(compileRedirectChain({ sourceType: "page", sourcePath: "  ", target: "/new", kind: "permanent", keepSubpath: false })).toBeNull();
    expect(compileRedirectChain({ sourceType: "page", sourcePath: "old", target: "", kind: "permanent", keepSubpath: false })).toBeNull();
  });
});

function makeChain(partial: Partial<RewriteChain>): RewriteChain {
  return {
    lineNumber: 1,
    conds: [],
    rule: { pattern: "^old/?$", substitution: "/new/", flags: ["L", "R=301"] },
    ...partial,
  };
}

describe("redirect chain detection + summaries", () => {
  it("flags plain redirect chains and rejects preset chains", () => {
    expect(isRedirectChain(makeChain({}))).toBe(true);
    expect(isRedirectChain(makeChain({ rule: { pattern: "^(.*)$", substitution: "/x", flags: ["L"] } }))).toBe(false);
    expect(isRedirectChain(makeChain({
      conds: [{ testString: "%{HTTPS}", condPattern: "off", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://%{HTTP_HOST}/$1", flags: ["L", "R=301"] },
    }))).toBe(false);
  });

  it("reverse-maps a compiled redirect back to friendly fields", () => {
    const chain = makeChain({
      lineNumber: 4,
      rule: { pattern: "^old\\-folder/(.*)$", substitution: "/new/$1", flags: ["L", "R=301"] },
    });
    expect(summarizeRedirectChain(chain)).toEqual({
      source: "old-folder",
      target: "/new/$1",
      code: "301",
      keepSubpath: true,
    });
  });

  it("detects temporary (302) codes", () => {
    const chain = makeChain({ rule: { pattern: "^a/?$", substitution: "/b", flags: ["L", "R=302"] } });
    expect(summarizeRedirectChain(chain)?.code).toBe("302");
  });
});

describe("canonical presets", () => {
  it("defines exactly forceHttps, forceWww, and removeWww", () => {
    expect(CANONICAL_PRESETS.map((preset) => preset.id)).toEqual(["forceHttps", "forceWww", "removeWww"]);
  });

  it("matches a loaded chain to its preset", () => {
    const forceHttps = CANONICAL_PRESETS.find((preset) => preset.id === "forceHttps")!;
    const chain = makeChain({
      conds: [{ testString: "%{HTTPS}", condPattern: "off", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://%{HTTP_HOST}/$1", flags: ["L", "R=301"] },
    });
    expect(findPresetForChain(chain)?.id).toBe("forceHttps");
    expect(isPresetActive(chain, forceHttps)).toBe(true);
  });

  it("does not match chains with different flags or patterns", () => {
    const forceHttps = CANONICAL_PRESETS.find((preset) => preset.id === "forceHttps")!;
    expect(isPresetActive(makeChain({
      conds: [{ testString: "%{HTTPS}", condPattern: "off", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://%{HTTP_HOST}/$1", flags: ["R=301"] },
    }), forceHttps)).toBe(false);
    expect(isPresetActive(makeChain({ rule: { pattern: "^old/?$", substitution: "/new/", flags: ["L", "R=301"] } }), forceHttps)).toBe(false);
  });

  it("treats flag order as insignificant in signatures", () => {
    const forceWww = CANONICAL_PRESETS.find((preset) => preset.id === "forceWww")!;
    const chain = makeChain({
      conds: [{ testString: "%{HTTP_HOST}", condPattern: "!^www\\.", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://www.%{HTTP_HOST}/$1", flags: ["R=301", "L"] },
    });
    expect(isPresetActive(chain, forceWww)).toBe(true);
    expect(chainSignature(chain)).toBe(chainSignature(forceWww.core));
  });

  it("builds update and delete payloads", () => {
    const removeWww = CANONICAL_PRESETS.find((preset) => preset.id === "removeWww")!;
    expect(buildPresetUpdateItem(removeWww, 7)).toEqual({
      lineNumber: 7,
      conds: [{ testString: "%{HTTP_HOST}", condPattern: "^www\\.(.+)$", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://%1/$1", flags: ["L", "R=301"] },
    });
    expect(buildPresetDeleteItem(7)).toEqual({ lineNumber: 7 });
  });
});

describe("renderChainSnippet", () => {
  it("renders conds before the rule and brackets flags", () => {
    const forceHttps = CANONICAL_PRESETS.find((preset) => preset.id === "forceHttps")!;
    expect(renderChainSnippet(forceHttps.core)).toBe(
      "RewriteCond %{HTTPS} off\nRewriteRule ^(.*)$ https://%{HTTP_HOST}/$1 [L,R=301]",
    );
  });

  it("omits brackets when there are no flags", () => {
    expect(renderChainSnippet({
      conds: [{ testString: "%{HTTPS}", condPattern: "off", flags: [] }],
      rule: { pattern: "^a/?$", substitution: "/b", flags: [] },
    })).toBe("RewriteCond %{HTTPS} off\nRewriteRule ^a/?$ /b");
  });
});
