// Friendly URL rewrite builder — pure logic, no React.
// Compiles customer-friendly redirect inputs into Enhance `RewriteChain`
// payloads (conds + rule + flags) and renders .htaccess previews.
// Enhance contract (repo-docs/enhance-oas3-api.yaml):
//   RewriteChain  { lineNumber, conds: [{ testString, condPattern, flags }], rule: { pattern, substitution, flags } }
//   UpdateRewriteChain — omitting `rule` deletes the chain at `lineNumber`.

export interface RewriteCond {
  testString: string;
  condPattern: string;
  flags: string[];
}

export interface RewriteRule {
  pattern: string;
  substitution: string;
  flags: string[];
}

export interface RewriteChain {
  lineNumber: number;
  conds: RewriteCond[];
  rule: RewriteRule;
}

export interface ChainCore {
  conds: RewriteCond[];
  rule: RewriteRule;
}

export type RedirectKind = "permanent" | "temporary";
export type RedirectSourceType = "page" | "folder";

export interface RedirectBuilderInput {
  sourceType: RedirectSourceType;
  sourcePath: string;
  target: string;
  kind: RedirectKind;
  keepSubpath: boolean;
}

// ---------------------------------------------------------------------------
// Normalization helpers
// ---------------------------------------------------------------------------

const REGEX_SPECIALS_IN_CLASS = /[.*+?^${}()|[\]\\-]/g;

function escapeRegExp(value: string): string {
  return value.replace(REGEX_SPECIALS_IN_CLASS, "\\$&");
}

/**
 * Strips the regex furniture the old raw form taught users to paste
 * (`^`, `$`, trailing `/?$`) plus surrounding slashes, so the friendly
 * builder accepts `old-page`, `/old-page/`, and `^old-page/?$` alike.
 */
export function normalizeSourcePath(input: string): string {
  let value = input.trim();
  // Strip the optional-trailing-slash suffix before bare anchors.
  value = value.replace(/\/\?\$$/, "").replace(/\/\?$/, "");
  value = value.replace(/^\^/, "").replace(/\$$/, "");
  value = value.replace(/^\/+/, "").replace(/\/+$/, "");
  return value;
}

export function normalizeTarget(input: string): string {
  return input.trim();
}

export function isExternalTarget(target: string): boolean {
  return /^https?:\/\//i.test(target);
}

export function isRedirectInputValid(input: RedirectBuilderInput): boolean {
  return normalizeSourcePath(input.sourcePath).length > 0 && normalizeTarget(input.target).length > 0;
}

// ---------------------------------------------------------------------------
// Friendly form -> RewriteChain compiler
// ---------------------------------------------------------------------------

function redirectFlags(kind: RedirectKind): string[] {
  return ["L", kind === "temporary" ? "R=302" : "R=301"];
}

/**
 * Compiles the friendly builder state into a chain core (no lineNumber).
 * Returns null when required inputs are missing.
 */
export function compileRedirectChain(input: RedirectBuilderInput): ChainCore | null {
  const source = normalizeSourcePath(input.sourcePath);
  const target = normalizeTarget(input.target);
  if (!source || !target) return null;

  const sourcePattern = escapeRegExp(source);
  const flags = redirectFlags(input.kind);

  if (input.sourceType === "page") {
    return {
      conds: [],
      rule: { pattern: `^${sourcePattern}/?$`, substitution: target, flags },
    };
  }

  // Folder mode: match the folder itself plus everything below it.
  // `/$1` re-appends the captured subpath for both site paths and external URLs.
  if (input.keepSubpath) {
    const base = target.endsWith("/") ? target.slice(0, -1) : target;
    return {
      conds: [],
      rule: { pattern: `^${sourcePattern}/(.*)$`, substitution: `${base}/$1`, flags },
    };
  }

  return {
    conds: [],
    rule: { pattern: `^${sourcePattern}/?$`, substitution: target, flags },
  };
}

/** Full update item (with lineNumber) ready for PATCH /hosting/web/:id/htaccess. */
export function buildRedirectUpdateItem(input: RedirectBuilderInput, lineNumber: number) {
  const core = compileRedirectChain(input);
  if (!core) return null;
  return { lineNumber, ...core };
}

// ---------------------------------------------------------------------------
// Chain -> friendly summary (for the redirects listing)
// ---------------------------------------------------------------------------

export interface RedirectChainSummary {
  source: string;
  target: string;
  code: "301" | "302" | null;
  keepSubpath: boolean;
}

function unescapeRegExp(value: string): string {
  return value.replace(/\\([.*+?^${}()|[\]\\-])/g, "$1");
}

/** True for plain redirect chains: no conds and an R flag. Presets have conds, so they never match. */
export function isRedirectChain(chain: RewriteChain): boolean {
  if (!chain?.rule) return false;
  if (Array.isArray(chain.conds) && chain.conds.length > 0) return false;
  return chain.rule.flags.some((flag) => /^R(=\d+)?$/i.test(flag.trim()));
}

/** Best-effort reverse mapping of a compiled redirect chain back to friendly fields. */
export function summarizeRedirectChain(chain: RewriteChain): RedirectChainSummary | null {
  if (!isRedirectChain(chain)) return null;

  const pattern = chain.rule.pattern;
  const keepSubpath = /\/\(\.\*\)\$$/.test(pattern);
  let source = pattern
    .replace(/^\^/, "")
    .replace(/\/\?\$$/, "")
    .replace(/\/\(\.\*\)\$$/, "");
  source = unescapeRegExp(source);

  const rFlag = chain.rule.flags.find((flag) => /^R(=\d+)?$/i.test(flag.trim()));
  const code = rFlag && /=/.test(rFlag) ? (/=\s*302$/.test(rFlag.trim()) ? "302" : "301") : null;

  return {
    source,
    target: chain.rule.substitution,
    code,
    keepSubpath,
  };
}

// ---------------------------------------------------------------------------
// Canonical presets (Force HTTPS / Force www / Remove www)
// ---------------------------------------------------------------------------

export type CanonicalPresetId = "forceHttps" | "forceWww" | "removeWww";

export interface CanonicalPreset {
  id: CanonicalPresetId;
  label: string;
  description: string;
  core: ChainCore;
}

export const CANONICAL_PRESETS: CanonicalPreset[] = [
  {
    id: "forceHttps",
    label: "Force HTTPS",
    description: "Redirect all HTTP traffic to the secure HTTPS version of the site.",
    core: {
      conds: [{ testString: "%{HTTPS}", condPattern: "off", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://%{HTTP_HOST}/$1", flags: ["L", "R=301"] },
    },
  },
  {
    id: "forceWww",
    label: "Force www",
    description: "Always send visitors to the www. version of the domain.",
    core: {
      conds: [{ testString: "%{HTTP_HOST}", condPattern: "!^www\\.", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://www.%{HTTP_HOST}/$1", flags: ["L", "R=301"] },
    },
  },
  {
    id: "removeWww",
    label: "Remove www",
    description: "Always send visitors to the bare domain without www.",
    core: {
      conds: [{ testString: "%{HTTP_HOST}", condPattern: "^www\\.(.+)$", flags: [] }],
      rule: { pattern: "^(.*)$", substitution: "https://%1/$1", flags: ["L", "R=301"] },
    },
  },
];

function normalizeSignatureParts(parts: {
  conds?: RewriteCond[];
  rule?: RewriteRule | null;
}): string {
  const conds = (parts.conds ?? []).map((cond) => [
    (cond.testString ?? "").trim(),
    (cond.condPattern ?? "").trim(),
    [...(cond.flags ?? [])].map((flag) => flag.trim()).sort(),
  ]);
  const rule = parts.rule
    ? [
        (parts.rule.pattern ?? "").trim(),
        (parts.rule.substitution ?? "").trim(),
        [...(parts.rule.flags ?? [])].map((flag) => flag.trim()).sort(),
      ]
    : null;
  return JSON.stringify({ conds, rule });
}

/** Stable signature used to match loaded .htaccess chains against presets. */
export function chainSignature(core: ChainCore): string {
  return normalizeSignatureParts(core);
}

export function findPresetForChain(chain: RewriteChain): CanonicalPreset | null {
  const signature = normalizeSignatureParts({ conds: chain.conds, rule: chain.rule });
  return CANONICAL_PRESETS.find((preset) => normalizeSignatureParts(preset.core) === signature) ?? null;
}

export function isPresetActive(chain: RewriteChain | undefined, preset: CanonicalPreset): boolean {
  if (!chain) return false;
  return normalizeSignatureParts({ conds: chain.conds, rule: chain.rule }) === normalizeSignatureParts(preset.core);
}

/** Full update item enabling a preset at the given line number. */
export function buildPresetUpdateItem(preset: CanonicalPreset, lineNumber: number) {
  return { lineNumber, conds: preset.core.conds, rule: preset.core.rule };
}

/** Delete item (rule omitted) for toggling a preset off at the given line number. */
export function buildPresetDeleteItem(lineNumber: number) {
  return { lineNumber };
}

// ---------------------------------------------------------------------------
// .htaccess snippet rendering (previews + advanced listing)
// ---------------------------------------------------------------------------

function formatFlags(flags: string[]): string {
  return flags.filter(Boolean).join(",");
}

/** Renders a chain as the .htaccess lines Enhance will write, e.g. `RewriteRule ^old/?$ /new/ [L,R=301]`. */
export function renderChainSnippet(core: ChainCore): string {
  const lines = core.conds.map(
    (cond) => `RewriteCond ${cond.testString} ${cond.condPattern}${cond.flags.length ? ` [${formatFlags(cond.flags)}]` : ""}`,
  );
  const flags = core.rule.flags.length ? ` [${formatFlags(core.rule.flags)}]` : "";
  lines.push(`RewriteRule ${core.rule.pattern} ${core.rule.substitution}${flags}`);
  return lines.join("\n");
}
