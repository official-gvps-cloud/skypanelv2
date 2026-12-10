import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import {
  DEFAULT_DEBUG_FLAGS,
  WORDPRESS_DEBUG_OPTION_KEYS,
  type MaintenanceModeStatus,
  type WordPressDebugFlags,
  type WordPressDebugOptionKey,
  type WordPressPlugin,
  type WordPressSettings,
  type WordPressTheme,
  type WordPressUser,
} from "./types";
import { readVersionValue, readWpConfigBool } from "./utils";
import { useWordPressAssetArtwork } from "./useWordPressAssetArtwork";

export interface WordPressToolkitUserInput {
  login: string;
  name: string;
  email: string;
  password: string;
}

export interface WordPressToolkitUserPatch {
  email?: string;
  name?: string;
  password?: string;
}

/**
 * All data + actions for one WordPress installation, shared by the toolkit tabs.
 *
 * Extracted unchanged (paths, payloads, toasts) from the former single-file
 * WordPressAppManager so the tabbed toolkit keeps the exact same backend
 * contract: `/hosting/wordpress/:subscriptionId/wordpress/:appId/...`.
 */
export function useWordPressToolkit(subscriptionId: string, appId: string, appVersion: string | null) {
  const [users, setUsers] = useState<WordPressUser[]>([]);
  const [plugins, setPlugins] = useState<WordPressPlugin[]>([]);
  const [themes, setThemes] = useState<WordPressTheme[]>([]);
  const [settings, setSettings] = useState<WordPressSettings | null>(null);
  const [maintenanceMode, setMaintenanceMode] = useState<MaintenanceModeStatus>("deactivated");
  const [version, setVersion] = useState<string | null>(null);
  const [wpDebugFlags, setWpDebugFlags] = useState<WordPressDebugFlags>(DEFAULT_DEBUG_FLAGS);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);
  const [updatingUser, setUpdatingUser] = useState(false);
  const [installingPlugin, setInstallingPlugin] = useState(false);
  const [installingTheme, setInstallingTheme] = useState(false);

  const { pluginArtwork, themeArtwork } = useWordPressAssetArtwork(subscriptionId, appId, plugins, themes);

  const loadAppDetails = useCallback(
    async (options?: { refreshCache?: boolean }) => {
      if (!subscriptionId) return;
      setDetailsLoading(true);
      try {
        const cacheQuery = options?.refreshCache ? "?refreshCache=true" : "";
        const wpConfigReads = WORDPRESS_DEBUG_OPTION_KEYS.map((key) =>
          apiClient
            .get<unknown>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/wp-config/${encodeURIComponent(key)}`)
            .then((payload) => readWpConfigBool(payload, key))
            .catch(() => false),
        );

        const [usersRes, settingsRes, pluginsRes, themesRes, versionRes, maintenanceRes, ...debugBools] = await Promise.all([
          apiClient.get<{ users?: WordPressUser[] }>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/users${cacheQuery}`),
          apiClient.get<{ settings?: WordPressSettings }>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/settings`),
          apiClient.get<{ plugins?: WordPressPlugin[] }>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/plugins${cacheQuery}`),
          apiClient.get<{ themes?: WordPressTheme[] }>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/themes${cacheQuery}`),
          apiClient.get<unknown>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/version`),
          apiClient.get<{ status?: MaintenanceModeStatus }>(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/maintenance-mode`),
          ...wpConfigReads,
        ]);

        setWpDebugFlags({
          WpDebug: Boolean(debugBools[0]),
          WpDebugLog: Boolean(debugBools[1]),
          WpDebugDisplay: Boolean(debugBools[2]),
        });

        setUsers(usersRes.users ?? []);
        if (settingsRes.settings) setSettings(settingsRes.settings);
        setPlugins(pluginsRes.plugins ?? []);
        setThemes(themesRes.themes ?? []);
        setMaintenanceMode(maintenanceRes.status ?? "deactivated");
        const fetchedVersion = readVersionValue(versionRes);
        if (fetchedVersion) setVersion(fetchedVersion);
      } catch (err) {
        toast.errorDescribed("Failed to load app details", err instanceof Error ? err.message : "Unknown error");
      } finally {
        setDetailsLoading(false);
      }
    },
    [subscriptionId, appId],
  );

  useEffect(() => {
    loadAppDetails();
  }, [loadAppDetails]);

  const updateSettingsDraft = (key: keyof WordPressSettings, value: WordPressSettings[keyof WordPressSettings]) => {
    setSettings((prev) => ({ loginAccess: [], ...prev, [key]: value }));
  };

  const saveSettings = async () => {
    if (!subscriptionId || !settings) return;
    setSettingsSaving(true);
    try {
      await apiClient.patch(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/settings`, settings);
      toast.short("Settings saved");
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to save settings", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSettingsSaving(false);
    }
  };

  const toggleMaintenanceMode = async (enabled: boolean) => {
    if (!subscriptionId) return;
    setActionLoading(`maintenance`);
    try {
      const result = await apiClient.put<{ status?: MaintenanceModeStatus }>(
        `/hosting/wordpress/${subscriptionId}/wordpress/${appId}/maintenance-mode`,
        { enabled },
      );
      setMaintenanceMode(result.status ?? (enabled ? "active" : "deactivated"));
      toast.short(enabled ? "Maintenance mode enabled" : "Maintenance mode disabled");
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to update maintenance mode", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const setDebugFlag = async (key: WordPressDebugOptionKey, enabled: boolean) => {
    if (!subscriptionId) return;
    setActionLoading(`wp-debug-${key}`);
    try {
      await apiClient.put(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/wp-config`, {
        [key]: enabled,
      });
      toast.short(key === "WpDebug"
          ? enabled
            ? "WP_DEBUG enabled"
            : "WP_DEBUG disabled"
          : key === "WpDebugLog"
            ? enabled
              ? "WP_DEBUG_LOG enabled"
              : "WP_DEBUG_LOG disabled"
            : enabled
              ? "WP_DEBUG_DISPLAY enabled"
              : "WP_DEBUG_DISPLAY disabled");
      setWpDebugFlags((prev) => ({ ...prev, [key]: enabled }));
    } catch (err) {
      toast.errorDescribed("Failed to update WordPress wp-config debug option", err instanceof Error ? err.message : "Unknown error");
      await loadAppDetails({ refreshCache: true });
    } finally {
      setActionLoading(null);
    }
  };

  const openSso = async (userId: string) => {
    try {
      const res = await apiClient.get<{ url?: string }>(
        `/hosting/wordpress/${subscriptionId}/wordpress/${appId}/users/${encodeURIComponent(userId)}/sso`,
      );
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        toast.error("SSO URL not available");
      }
    } catch (err) {
      toast.errorDescribed("Failed to get SSO URL", err instanceof Error ? err.message : "Unknown error");
    }
  };

  const updateVersion = async () => {
    if (!subscriptionId) return;
    setActionLoading(`version`);
    try {
      const work = apiClient.patch(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/version`, {});
      toast.promise(work, {
        loading: "Updating WordPress version…",
        success: "WordPress version update initiated",
        error: (e: any) => e?.message || "Failed to update version",
      });
      await work;
      await loadAppDetails({ refreshCache: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setActionLoading(null);
    }
  };

  const createUser = async (input: WordPressToolkitUserInput): Promise<boolean> => {
    if (!subscriptionId) return false;
    setCreatingUser(true);
    try {
      await apiClient.post(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/users`, {
        login: input.login,
        name: input.name,
        email: input.email,
        password: input.password,
      });
      toast.short("User created");
      await loadAppDetails();
      return true;
    } catch (err) {
      toast.errorDescribed("Failed to create user", err instanceof Error ? err.message : "Unknown error");
      return false;
    } finally {
      setCreatingUser(false);
    }
  };

  const updateUser = async (userId: string, patch: WordPressToolkitUserPatch): Promise<boolean> => {
    if (!subscriptionId) return false;
    setUpdatingUser(true);
    try {
      await apiClient.patch(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/users/${encodeURIComponent(userId)}`, patch);
      toast.short("User updated");
      await loadAppDetails({ refreshCache: true });
      return true;
    } catch (err) {
      toast.errorDescribed("Failed to update user", err instanceof Error ? err.message : "Unknown error");
      return false;
    } finally {
      setUpdatingUser(false);
    }
  };

  const deleteUser = async (userId: string, username: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete WordPress user "${username}"?`)) return;
    setActionLoading(`user-${userId}`);
    try {
      await apiClient.delete(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/users/${encodeURIComponent(userId)}`);
      toast.short(`User "${username}" deleted`);
      await loadAppDetails();
    } catch (err) {
      toast.errorDescribed("Failed to delete user", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const installPlugin = async (slug: string): Promise<boolean> => {
    const trimmed = slug.trim();
    if (!subscriptionId || !trimmed) return false;
    setInstallingPlugin(true);
    try {
      const work = apiClient.post(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/plugins`, {
        slug: trimmed,
      });
      toast.promise(work, {
        loading: `Installing plugin "${trimmed}"…`,
        success: "Plugin installed",
        error: (e: any) => e?.message || "Failed to install plugin",
      });
      await work;
      await loadAppDetails({ refreshCache: true });
      return true;
    } catch {
      // error already toasted by promise helper
      return false;
    } finally {
      setInstallingPlugin(false);
    }
  };

  const updatePluginSettings = async (pluginName: string, payload: Record<string, string>) => {
    if (!subscriptionId) return;
    setActionLoading(`plugin-${pluginName}`);
    try {
      await apiClient.patch(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/plugins/${encodeURIComponent(pluginName)}`, payload);
      toast.short(`Plugin "${pluginName}" updated`);
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to update plugin", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const updatePluginVersion = async (pluginName: string) => {
    if (!subscriptionId) return;
    setActionLoading(`plugin-version-${pluginName}`);
    try {
      await apiClient.patch(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/plugins/${encodeURIComponent(pluginName)}/version`, {});
      toast.short(`Plugin "${pluginName}" update initiated`);
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to update plugin version", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const deletePlugin = async (pluginName: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete plugin "${pluginName}"?`)) return;
    setActionLoading(`plugin-${pluginName}`);
    try {
      const work = apiClient.delete(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/plugins/${encodeURIComponent(pluginName)}`);
      toast.promise(work, {
        loading: `Deleting plugin "${pluginName}"…`,
        success: `Plugin "${pluginName}" deleted`,
        error: (e: any) => e?.message || "Failed to delete plugin",
      });
      await work;
      await loadAppDetails({ refreshCache: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setActionLoading(null);
    }
  };

  const installTheme = async (slug: string): Promise<boolean> => {
    const trimmed = slug.trim();
    if (!subscriptionId || !trimmed) return false;
    setInstallingTheme(true);
    try {
      const work = apiClient.post(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/themes`, {
        slug: trimmed,
      });
      toast.promise(work, {
        loading: `Installing theme "${trimmed}"…`,
        success: "Theme installed",
        error: (e: any) => e?.message || "Failed to install theme",
      });
      await work;
      await loadAppDetails({ refreshCache: true });
      return true;
    } catch {
      // error already toasted by promise helper
      return false;
    } finally {
      setInstallingTheme(false);
    }
  };

  const updateThemeVersion = async (themeName: string) => {
    if (!subscriptionId) return;
    setActionLoading(`theme-update-${themeName}`);
    try {
      await apiClient.post(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/themes/${encodeURIComponent(themeName)}/update`);
      toast.short(`Theme "${themeName}" update initiated`);
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to update theme", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const toggleThemeAutoUpdate = async (themeName: string, enabled: boolean) => {
    if (!subscriptionId) return;
    setActionLoading(`theme-auto-${themeName}`);
    try {
      await apiClient.patch(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/themes/${encodeURIComponent(themeName)}/auto-update`, { enabled });
      toast.short(`Theme "${themeName}" auto-update ${enabled ? "enabled" : "disabled"}`);
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to update theme auto-update", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const activateTheme = async (themeName: string) => {
    if (!subscriptionId) return;
    setActionLoading(`theme-${themeName}`);
    try {
      await apiClient.post(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/themes/${encodeURIComponent(themeName)}/activate`);
      toast.short(`Theme "${themeName}" activated`);
      await loadAppDetails({ refreshCache: true });
    } catch (err) {
      toast.errorDescribed("Failed to activate theme", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const deleteTheme = async (themeName: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete theme "${themeName}"?`)) return;
    setActionLoading(`theme-${themeName}`);
    try {
      const work = apiClient.delete(`/hosting/wordpress/${subscriptionId}/wordpress/${appId}/themes/${encodeURIComponent(themeName)}`);
      toast.promise(work, {
        loading: `Deleting theme "${themeName}"…`,
        success: `Theme "${themeName}" deleted`,
        error: (e: any) => e?.message || "Failed to delete theme",
      });
      await work;
      await loadAppDetails({ refreshCache: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setActionLoading(null);
    }
  };

  // Version falls back to the Apps-tab list version until the app details load.

  return {
    // data
    users,
    plugins,
    themes,
    settings,
    maintenanceMode,
    version: version ?? appVersion,
    wpDebugFlags,
    pluginArtwork,
    themeArtwork,
    // loading/busy flags
    loading: detailsLoading,
    settingsSaving,
    actionLoading,
    creatingUser,
    updatingUser,
    installingPlugin,
    installingTheme,
    // actions
    refresh: loadAppDetails,
    updateVersion,
    updateSettingsDraft,
    saveSettings,
    toggleMaintenanceMode,
    setDebugFlag,
    openSso,
    createUser,
    updateUser,
    deleteUser,
    installPlugin,
    updatePluginSettings,
    updatePluginVersion,
    deletePlugin,
    installTheme,
    updateThemeVersion,
    toggleThemeAutoUpdate,
    activateTheme,
    deleteTheme,
  };
}

export type WordPressToolkit = ReturnType<typeof useWordPressToolkit>;
