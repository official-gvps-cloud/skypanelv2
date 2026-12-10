import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { apiClient } from "@/lib/api";
import {
  DEFAULT_THEME_ID,
  ThemeId,
  ThemePreset,
  themePresets,
  ThemeVariables,
} from "@/theme/presets";

interface ThemeConfigPayload {
  presetId?: string;
  uiStyle?: string | null;
  customPreset?: ThemePresetLike | null;
  siteName?: string | null;
  logoUrl?: string | null;
  faviconUrl?: string | null;
}

interface ThemePresetLike {
  id?: string;
  label?: string;
  description?: string;
  light?: Record<string, unknown>;
  dark?: Record<string, unknown>;
}

export interface BrandingConfig {
  siteName: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
}

const DEFAULT_BRANDING: BrandingConfig = {
  siteName: null,
  logoUrl: null,
  faviconUrl: null,
};

const DEFAULT_FAVICON_HREF = "/favicon.svg";

export type UiStyle = "default" | "neobrutalism";

const UI_STYLE_STORAGE_KEY = "skypanelv2:ui-style";

interface ThemeContextValue {
  themeId: ThemeId;
  setTheme: (themeId: ThemeId) => void;
  themes: ThemePreset[];
  reloadTheme: () => Promise<void>;
  customPreset: ThemePreset | null;
  branding: BrandingConfig;
  uiStyle: UiStyle;
  setUiStyle: (style: UiStyle) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY = "skypanelv2:theme";
const STYLE_ELEMENT_ID = "skypanelv2-theme-style";
const BASE_THEME_IDS = new Set(themePresets.map((preset) => preset.id));

const isHslChannels = (value: string): boolean => {
  const v = value.trim();
  // e.g. "188 82% 33%" or "0 0% 100% / 0.5" — not already hsl()/oklch()/var()
  if (/^(hsl|oklch|rgb|var|color-mix)\(/i.test(v)) return false;
  if (v.includes("'") || v.includes('"') || v.includes("rem") || v.includes("px")) return false;
  return /^\d+(\.\d+)?\s+\d+(\.\d+)?%\s+\d+(\.\d+)?%/.test(v);
};

const formatCssValue = (key: string, value: string): string => {
  if (key === "font-sans" || key === "font-mono" || key === "font-heading" || key === "radius") {
    return value;
  }
  if (isHslChannels(value)) {
    return `hsl(${value})`;
  }
  return value;
};

const serializeVariables = (vars: ThemeVariables): string =>
  Object.entries(vars)
    .map(([key, value]) => `  --${key}: ${formatCssValue(key, value)};`)
    .join("\n");

const ensureStyleElement = (): HTMLStyleElement | null => {
  if (typeof document === "undefined") {
    return null;
  }

  let styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;

  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.setAttribute("data-managed-by", "ThemeContext");
    document.head.appendChild(styleEl);
  }

  return styleEl;
};

const applyTheme = (preset: ThemePreset) => {
  if (typeof document === "undefined") {
    return;
  }

  const styleEl = ensureStyleElement();
  if (!styleEl) {
    return;
  }

  const lightBlock = serializeVariables(preset.light);
  const darkBlock = serializeVariables(preset.dark);

  styleEl.textContent = `:root {\n${lightBlock}\n}\n:root.dark, .dark {\n${darkBlock}\n}`;
  document.documentElement.dataset.theme = preset.id;
};

const getStoredTheme = (): ThemeId | null => {
  if (typeof window === "undefined") {
    return null;
  }

  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (!stored) {
    return null;
  }

  if (stored === "custom") {
    return "custom";
  }

  return themePresets.some((preset) => preset.id === stored)
    ? (stored as ThemeId)
    : null;
};

const sanitizeThemePreset = (preset: ThemePresetLike | null | undefined): ThemePreset | null => {
  if (!preset) {
    return null;
  }

  const label = typeof preset.label === "string" && preset.label.trim().length > 0
    ? preset.label.trim()
    : "Custom Theme";

  const description = typeof preset.description === "string"
    ? preset.description
    : "User-defined theme preset.";

  const sanitizeVariables = (vars: Record<string, unknown> | undefined): ThemeVariables => {
    if (!vars) {
      return {};
    }
    const entries: [string, string][] = [];
    for (const [key, value] of Object.entries(vars)) {
      if (typeof value === "string") {
        entries.push([key, value]);
      }
    }
    return Object.fromEntries(entries);
  };

  const light = sanitizeVariables(preset.light);
  const dark = sanitizeVariables(preset.dark);

  if (Object.keys(light).length === 0 || Object.keys(dark).length === 0) {
    return null;
  }

  return {
    id: "custom",
    label,
    description,
    light,
    dark,
  };
};

/** Apply the interface-style attribute + localStorage mirror.
 * dataset name uiStyle → attribute data-ui-style, matching the gate in
 * src/styles/neobrutalism.css and the pre-paint mirror in public/theme-init.js. */
const applyUiStyle = (style: UiStyle) => {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.dataset.uiStyle = style;
  try {
    window.localStorage.setItem(UI_STYLE_STORAGE_KEY, style);
  } catch {
    // localStorage unavailable (private mode / storage quota) — attribute already applied.
  }
};

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [themeId, setThemeId] = useState<ThemeId>(() => getStoredTheme() ?? DEFAULT_THEME_ID);
  const [customPreset, setCustomPreset] = useState<ThemePreset | null>(null);
  const [branding, setBranding] = useState<BrandingConfig>(DEFAULT_BRANDING);
  const [uiStyle, setUiStyleState] = useState<UiStyle>(() => {
    if (typeof window === "undefined") {
      return "default";
    }
    return window.localStorage.getItem(UI_STYLE_STORAGE_KEY) === "neobrutalism" ? "neobrutalism" : "default";
  });

  const themes = useMemo<ThemePreset[]>(() => {
    if (!customPreset) {
      return themePresets;
    }
    const withoutDuplicate = themePresets.filter((preset) => preset.id !== customPreset.id);
    return [...withoutDuplicate, customPreset];
  }, [customPreset]);

  const activePreset = useMemo<ThemePreset>(() => {
    const found = themes.find((item) => item.id === themeId);
    return found ?? themes[0];
  }, [themes, themeId]);

  useLayoutEffect(() => {
    applyTheme(activePreset);
  }, [activePreset]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, activePreset.id);
  }, [activePreset.id]);

  // Note: Light/dark mode is handled by the local useTheme hook
  // This context only manages theme presets and colors

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const uploaded = branding.faviconUrl;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    if (uploaded) {
      // Uploaded favicons are PNG/ICO/WebP — drop the svg+xml type from index.html.
      link.removeAttribute("type");
      link.href = uploaded;
    } else if (link.getAttribute("href") !== DEFAULT_FAVICON_HREF) {
      link.type = "image/svg+xml";
      link.href = DEFAULT_FAVICON_HREF;
    }
  }, [branding.faviconUrl]);

  const handleSetTheme = useCallback((next: ThemeId) => {
    setThemeId(next);
  }, []);

  const handleSetUiStyle = useCallback((next: UiStyle) => {
    setUiStyleState(next);
    applyUiStyle(next);
  }, []);

  const applyRemoteConfig = useCallback((config: ThemeConfigPayload | null | undefined) => {
    const remoteCustom = sanitizeThemePreset(config?.customPreset);
    const remotePresetId = typeof config?.presetId === "string" ? config?.presetId : undefined;

    setBranding({
      siteName: typeof config?.siteName === "string" && config.siteName.trim().length > 0 ? config.siteName : null,
      logoUrl: typeof config?.logoUrl === "string" && config.logoUrl.length > 0 ? config.logoUrl : null,
      faviconUrl: typeof config?.faviconUrl === "string" && config.faviconUrl.length > 0 ? config.faviconUrl : null,
    });

    const remoteUiStyle: UiStyle = config?.uiStyle === "neobrutalism" ? "neobrutalism" : "default";
    setUiStyleState((current) => {
      if (current === remoteUiStyle) return current;
      applyUiStyle(remoteUiStyle);
      return remoteUiStyle;
    });

    setCustomPreset((prev) => {
      const prevSerialized = JSON.stringify(prev);
      const nextSerialized = JSON.stringify(remoteCustom);
      if (prevSerialized === nextSerialized) return prev;
      return remoteCustom;
    });

    if (remotePresetId === "custom" && remoteCustom) {
      setThemeId((current) => current === "custom" ? current : "custom");
      return;
    }

    if (remotePresetId && BASE_THEME_IDS.has(remotePresetId as ThemeId)) {
      setThemeId((current) => current === (remotePresetId as ThemeId) ? current : (remotePresetId as ThemeId));
      return;
    }

    if (remoteCustom) {
      setThemeId((current) => current === "custom" ? current : "custom");
      return;
    }

    setThemeId((current) => (BASE_THEME_IDS.has(current) ? current : DEFAULT_THEME_ID));
  }, []);

  const fetchThemeConfig = useCallback(async () => {
    if (typeof window === "undefined") {
      return;
    }
    try {
      const payload = await apiClient.get<{ theme?: ThemeConfigPayload }>('/theme');
      const config: ThemeConfigPayload | null = payload?.theme ?? null;
      applyRemoteConfig(config);
    } catch (error) {
      console.warn('Theme config fetch failed:', error);
    }
  }, [applyRemoteConfig]);

  useEffect(() => {
    fetchThemeConfig();
  }, [fetchThemeConfig]);

  const reloadTheme = useCallback(async () => {
    await fetchThemeConfig();
  }, [fetchThemeConfig]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId: activePreset.id,
      setTheme: handleSetTheme,
      themes,
      reloadTheme,
      customPreset,
      branding,
      uiStyle,
      setUiStyle: handleSetUiStyle,
    }),
    [activePreset.id, handleSetTheme, themes, reloadTheme, customPreset, branding, uiStyle, handleSetUiStyle]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
