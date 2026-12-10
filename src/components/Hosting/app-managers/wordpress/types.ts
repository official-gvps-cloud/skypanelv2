/**
 * Shared types for the WordPress toolkit (Apps tab drill-down).
 *
 * Extracted from the former single-file WordPressAppManager so the tabbed
 * toolkit modules share one vocabulary. Backend calls are unchanged:
 * `/hosting/wordpress/:id/wordpress/:appId/...`.
 */

export interface WordPressUser {
  id: string;
  username: string;
  email: string;
  displayName?: string | null;
}

export interface WordPressPlugin {
  /** Enhance `WpPlugin.name` — plugin file path, e.g. "akismet/akismet.php" or "hello.php". */
  name: string;
  title?: string | null;
  version?: string | null;
  status?: string | null;
  update?: string | null;
  autoUpdate?: string | null;
  author?: string | null;
}

export interface WordPressTheme {
  /** Enhance `WpTheme.name` — theme directory name, e.g. "blocksy". */
  name: string;
  version?: string | null;
  status?: string | null;
  update?: string | null;
  autoUpdate?: string | null;
}

/** One WordPress.org catalog/search result (`/catalog/plugins`, `/catalog/themes`). */
export interface WordPressCatalogItem {
  slug: string;
  name: string;
  version?: string | null;
  author?: string | null;
  rating?: number | null;
  activeInstalls?: number | null;
  downloads?: number | null;
  lastUpdated?: string | null;
  shortDescription?: string | null;
  imageUrl?: string | null;
  homepageUrl?: string | null;
}

export interface WordPressCatalogResponse {
  items?: WordPressCatalogItem[];
  page?: number;
  pages?: number;
  total?: number;
}

/**
 * WordPress.org artwork/metadata for one installed plugin or theme, resolved
 * in batch via `GET /hosting/wordpress/:id/wordpress/:appId/assets/lookup`.
 */
export type WordPressAssetMeta = WordPressCatalogItem;

export interface WordPressSettings {
  autoUpdateCore?: "major" | "minor";
  loginAccess: string[];
}

export type MaintenanceModeStatus = "active" | "deactivated";

/** Enhance `WordpressConfig` debug keys (`repo-docs/enhance-oas3-api.yaml`, schemas WpDebug, WpDebugLog, WpDebugDisplay). */
export const WORDPRESS_DEBUG_OPTION_KEYS = ["WpDebug", "WpDebugLog", "WpDebugDisplay"] as const;
export type WordPressDebugOptionKey = (typeof WORDPRESS_DEBUG_OPTION_KEYS)[number];

export interface WordPressDebugFlags {
  WpDebug: boolean;
  WpDebugLog: boolean;
  WpDebugDisplay: boolean;
}

export const DEFAULT_DEBUG_FLAGS: WordPressDebugFlags = { WpDebug: false, WpDebugLog: false, WpDebugDisplay: false };
