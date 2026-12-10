/**
 * Pure helpers for the WordPress toolkit (Apps tab drill-down).
 */

import type { WordPressDebugOptionKey } from "./types";

/**
 * Derives the WordPress.org plugin slug from an Enhance `WpPlugin.name`.
 *
 * Enhance names are plugin file references: `akismet/akismet.php` (dir kind —
 * the directory is the slug) or `hello.php` (file kind — the file base name
 * is the best guess; e.g. Hello Dolly's true slug is `hello-dolly`, so file
 * kinds may miss and the UI falls back to a generic icon).
 */
export function pluginNameToSlug(name: string): string {
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.includes("/")) {
    return trimmed.split("/")[0]!.trim();
  }
  return trimmed.replace(/\.php$/, "");
}

/**
 * Derives the WordPress.org theme slug from an Enhance `WpTheme.name`.
 * `WpTheme.name` is the theme directory name, which matches the slug.
 */
export function themeNameToSlug(name: string): string {
  return name.trim().toLowerCase();
}

export function readWpConfigBool(payload: unknown, key: WordPressDebugOptionKey): boolean {
  if (!payload || typeof payload !== "object") return false;
  const v = (payload as Record<string, unknown>)[key];
  return v === true || v === "true" || v === 1;
}

export function readVersionValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && typeof (value as Record<string, unknown>).version === "string") {
    return String((value as Record<string, unknown>).version).trim();
  }
  return null;
}

export function formatCatalogMetric(value?: number | null): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return new Intl.NumberFormat(undefined, { notation: value >= 10000 ? "compact" : "standard" }).format(value);
}
