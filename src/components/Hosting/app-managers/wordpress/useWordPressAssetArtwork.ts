import { useEffect, useMemo, useState } from "react";
import { apiClient } from "@/lib/api";
import type { WordPressAssetMeta, WordPressPlugin, WordPressTheme } from "./types";
import { pluginNameToSlug, themeNameToSlug } from "./utils";

/**
 * Resolves WordPress.org artwork (plugin icons, theme screenshots) plus catalog
 * metadata (author, homepage) for the plugins/themes installed on one WordPress
 * app, via `GET /hosting/wordpress/:id/wordpress/:appId/assets/lookup`.
 *
 * Enhance's `WpPlugin`/`WpTheme` listings carry no images, so the toolkit resolves
 * them client-side by slug. Artwork is cosmetic: every failure degrades to a
 * fallback icon instead of surfacing an error.
 */
export function useWordPressAssetArtwork(
  subscriptionId: string,
  appId: string,
  plugins: WordPressPlugin[],
  themes: WordPressTheme[],
) {
  const [pluginArtwork, setPluginArtwork] = useState<Record<string, WordPressAssetMeta>>({});
  const [themeArtwork, setThemeArtwork] = useState<Record<string, WordPressAssetMeta>>({});

  // Memoized slug lists: stable identities across renders so the effect below
  // only refires when the installed set actually changes (a fresh load), never
  // on plain re-renders.
  const pluginSlugs = useMemo(
    () => Array.from(new Set(plugins.map((plugin) => pluginNameToSlug(plugin.name)).filter(Boolean))),
    [plugins],
  );
  const themeSlugs = useMemo(
    () => Array.from(new Set(themes.map((theme) => themeNameToSlug(theme.name)).filter(Boolean))),
    [themes],
  );

  useEffect(() => {
    if (!subscriptionId || (pluginSlugs.length === 0 && themeSlugs.length === 0)) return;
    let cancelled = false;

    const params = new URLSearchParams();
    if (pluginSlugs.length > 0) params.set("plugins", pluginSlugs.join(","));
    if (themeSlugs.length > 0) params.set("themes", themeSlugs.join(","));

    apiClient
      .get<{ plugins?: Record<string, WordPressAssetMeta>; themes?: Record<string, WordPressAssetMeta> }>(
        `/hosting/wordpress/${subscriptionId}/wordpress/${appId}/assets/lookup?${params.toString()}`,
      )
      .then((data) => {
        if (cancelled) return;
        setPluginArtwork((prev) => ({ ...prev, ...(data.plugins ?? {}) }));
        setThemeArtwork((prev) => ({ ...prev, ...(data.themes ?? {}) }));
      })
      .catch(() => {
        // Artwork is cosmetic — fallback icons cover lookup failures.
      });

    return () => {
      cancelled = true;
    };
  }, [subscriptionId, appId, pluginSlugs, themeSlugs]);

  return { pluginArtwork, themeArtwork };
}
