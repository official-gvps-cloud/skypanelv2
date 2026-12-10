import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  Palette,
  Plus,
  Hash,
  Pipette,
  Sparkles,
  Save,
  Trash2,
  Upload,
  Image as ImageIcon,
  X,
} from "lucide-react";
import { HexColorPicker } from "react-colorful";
import { AdminPage } from "@/components/admin/AdminPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import type { UiStyle } from "@/contexts/ThemeContext";
import type { ThemePreset } from "@/theme/presets";
import { DEFAULT_THEME_ID, generateCustomTheme } from "@/theme/presets";

/* ------------------------------------------------------------------ */
/*  Brand identity + saved custom presets — additive to the base color */
/*  preset picker below. Self-contained: fetches/saves its own slice   */
/*  of the theme config directly rather than threading more props      */
/*  through src/pages/Admin.tsx.                                       */
/* ------------------------------------------------------------------ */

interface StoredPresetEntry {
  id: string;
  label: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

interface BrandThemeResponse {
  theme?: {
    siteName?: string | null;
    logoUrl?: string | null;
    faviconUrl?: string | null;
    uiStyle?: string | null;
    customPresets?: StoredPresetEntry[];
  };
}

async function uploadBrandAsset(
  kind: "logo" | "favicon",
  file: File,
): Promise<BrandThemeResponse> {
  const formData = new FormData();
  formData.append("file", file);
  // apiClient.postFormData already handles CSRF/org headers + credentials for multipart
  // uploads (used elsewhere for the SQL import flow) — reused rather than a raw fetch call.
  return apiClient.postFormData<BrandThemeResponse>(`/admin/theme/${kind}`, formData);
}

/* ------------------------------------------------------------------ */
/*  Quick-select preset swatches for the custom color picker           */
/* ------------------------------------------------------------------ */
const QUICK_COLORS = [
  { label: "Indigo", hex: "#6366f1" },
  { label: "Emerald", hex: "#10b981" },
  { label: "Rose", hex: "#f43f5e" },
  { label: "Amber", hex: "#f59e0b" },
  { label: "Lagoon", hex: "#1388c3" },
  { label: "Violet", hex: "#8b5cf6" },
  { label: "Pink", hex: "#ec4899" },
  { label: "Sky", hex: "#0ea5e9" },
  { label: "Lime", hex: "#84cc16" },
  { label: "Orange", hex: "#f97316" },
  { label: "Fuchsia", hex: "#d946ef" },
  { label: "Teal", hex: "#14b8a6" },
] as const;

type PickerTab = "picker" | "hex" | "presets";

export const AdminThemeSection: React.FC = () => {
  const { user } = useAuth();
  const { themeId, themes, setTheme, reloadTheme, uiStyle, setUiStyle } = useTheme();

  const [themeConfigLoading, setThemeConfigLoading] = useState(false);
  const [themeConfigLoaded, setThemeConfigLoaded] = useState(false);
  const [savingPresetId, setSavingPresetId] = useState<string | null>(null);

  const orderedThemes = useMemo(() => {
    const defaultPreset = themes.find((preset) => preset.id === DEFAULT_THEME_ID);
    if (!defaultPreset) return themes;
    return [defaultPreset, ...themes.filter((preset) => preset.id !== DEFAULT_THEME_ID)];
  }, [themes]);

  const fetchThemeConfiguration = useCallback(async () => {
    if (!user) return;
    try {
      setThemeConfigLoading(true);
      await apiClient.get<{ theme?: { updatedAt?: string } }>("/admin/theme");
      setThemeConfigLoaded(true);
    } catch (error) {
      console.error("Theme configuration fetch failed:", error);
      toast.error("Unable to load theme configuration");
    } finally {
      setThemeConfigLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user && !themeConfigLoaded) {
      fetchThemeConfiguration();
    }
  }, [user, themeConfigLoaded, fetchThemeConfiguration]);

  const handlePresetSelection = useCallback(
    async (preset: ThemePreset) => {
      if (!user) {
        toast.error("Authentication required");
        return;
      }

      try {
        setSavingPresetId(preset.id);
        setTheme(preset.id);

        const body: Record<string, unknown> = { presetId: preset.id };
        if (preset.id === "custom") {
          body.customPreset = { light: preset.light, dark: preset.dark };
        }
        const work = apiClient.put<{ theme?: { updatedAt?: string } }>("/admin/theme", body);
        toast.promise(work, {
          loading: `Applying ${preset.label} theme…`,
          success: `${preset.label} theme applied for all users.`,
          error: (e: any) => e?.message || "Failed to apply theme preset",
        });

        await work;
        await reloadTheme();
        setThemeConfigLoaded(false);
        await fetchThemeConfiguration();
      } catch (error) {
        console.error("Theme preset apply failed:", error);
        await reloadTheme();
      } finally {
        setSavingPresetId(null);
      }
    },
    [user, setTheme, reloadTheme, fetchThemeConfiguration],
  );

  const [customPickerOpen, setCustomPickerOpen] = useState(false);
  const [customColor, setCustomColor] = useState("#6366f1");
  const [customError, setCustomError] = useState<string | null>(null);
  const [activePickerTab, setActivePickerTab] = useState<PickerTab>("picker");

  // "Save as preset" is a small inline form inside the custom-picker dialog rather than a
  // second modal, since that's exactly where the admin already has colors picked out.
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);

  // Brand identity (site name / logo / favicon) + saved custom preset library.
  const [brandLoading, setBrandLoading] = useState(true);
  const [siteName, setSiteName] = useState("");
  const [savingSiteName, setSavingSiteName] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingFavicon, setUploadingFavicon] = useState(false);
  const [customPresets, setCustomPresets] = useState<StoredPresetEntry[]>([]);
  const [applyingPresetId, setApplyingPresetId] = useState<string | null>(null);
  const [deletingPresetId, setDeletingPresetId] = useState<string | null>(null);

  const fetchBrandConfig = useCallback(async () => {
    try {
      setBrandLoading(true);
      const payload = await apiClient.get<BrandThemeResponse>("/admin/theme");
      const theme = payload?.theme;
      setSiteName(theme?.siteName ?? "");
      setLogoUrl(theme?.logoUrl ?? null);
      setFaviconUrl(theme?.faviconUrl ?? null);
      setCustomPresets(theme?.customPresets ?? []);
    } catch (error) {
      console.error("Brand config fetch failed:", error);
    } finally {
      setBrandLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBrandConfig();
  }, [fetchBrandConfig]);

  const handleSaveSiteName = async () => {
    setSavingSiteName(true);
    try {
      const work = apiClient.put<BrandThemeResponse>("/admin/theme/branding", {
        siteName: siteName.trim() || null,
      });
      toast.promise(work, {
        loading: "Saving site name…",
        success: "Site name updated",
        error: (e: any) => e?.message || "Failed to update site name",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSavingSiteName(false);
    }
  };

  // Interface style toggle — optimistic flip, server round-trip via reloadTheme.
  // No clearEmailPaletteCache on the backend: colors are untouched by this setting.
  const [savingStyle, setSavingStyle] = useState(false);

  const handleUiStyleToggle = async (next: UiStyle) => {
    if (!user) {
      toast.error("Authentication required");
      return;
    }
    const previous = uiStyle;
    setUiStyle(next);
    setSavingStyle(true);
    try {
      const work = apiClient
        .put("/admin/theme/style", { uiStyle: next })
        .then(() => reloadTheme());
      toast.promise(work, {
        loading: next === "neobrutalism" ? "Enabling neobrutalism…" : "Restoring default style…",
        success: next === "neobrutalism" ? "Neobrutalism applied for all users." : "Default style applied for all users.",
        error: (e: any) => e?.message || "Failed to update interface style",
      });
      await work;
    } catch {
      setUiStyle(previous);
    } finally {
      setSavingStyle(false);
    }
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingLogo(true);
    try {
      const work = uploadBrandAsset("logo", file).then((payload) => {
        setLogoUrl(payload?.theme?.logoUrl ?? null);
      });
      toast.promise(work, {
        loading: "Uploading logo…",
        success: "Logo updated",
        error: (e: any) => e?.message || "Failed to upload logo",
      });
      await work;
      // Sync ThemeContext so every Logo surface + the tab favicon update now, not on next reload.
      await reloadTheme();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleLogoRemove = async () => {
    setUploadingLogo(true);
    try {
      const work = apiClient
        .delete<BrandThemeResponse>("/admin/theme/logo")
        .then((payload) => setLogoUrl(payload?.theme?.logoUrl ?? null));
      toast.promise(work, {
        loading: "Removing logo…",
        success: "Logo removed",
        error: (e: any) => e?.message || "Failed to remove logo",
      });
      await work;
      await reloadTheme();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleFaviconChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingFavicon(true);
    try {
      const work = uploadBrandAsset("favicon", file).then((payload) => {
        setFaviconUrl(payload?.theme?.faviconUrl ?? null);
      });
      toast.promise(work, {
        loading: "Uploading favicon…",
        success: "Favicon updated",
        error: (e: any) => e?.message || "Failed to upload favicon",
      });
      await work;
      await reloadTheme();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setUploadingFavicon(false);
    }
  };

  const handleFaviconRemove = async () => {
    setUploadingFavicon(true);
    try {
      const work = apiClient
        .delete<BrandThemeResponse>("/admin/theme/favicon")
        .then((payload) => setFaviconUrl(payload?.theme?.faviconUrl ?? null));
      toast.promise(work, {
        loading: "Removing favicon…",
        success: "Favicon removed",
        error: (e: any) => e?.message || "Failed to remove favicon",
      });
      await work;
      await reloadTheme();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setUploadingFavicon(false);
    }
  };

  const handleApplyPreset = async (preset: StoredPresetEntry) => {
    setApplyingPresetId(preset.id);
    try {
      const work = apiClient
        .put("/admin/theme", {
          presetId: "custom",
          customPreset: { label: preset.label, light: preset.light, dark: preset.dark },
        })
        .then(() => reloadTheme());
      toast.promise(work, {
        loading: `Applying "${preset.label}"…`,
        success: `"${preset.label}" applied for all users.`,
        error: (e: any) => e?.message || "Failed to apply theme preset",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setApplyingPresetId(null);
    }
  };

  const handleDeletePreset = async (preset: StoredPresetEntry) => {
    setDeletingPresetId(preset.id);
    try {
      const work = apiClient
        .delete(`/admin/theme/presets/${preset.id}`)
        .then(() => setCustomPresets((prev) => prev.filter((p) => p.id !== preset.id)));
      toast.promise(work, {
        loading: `Deleting "${preset.label}"…`,
        success: "Preset deleted",
        error: (e: any) => e?.message || "Failed to delete theme preset",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setDeletingPresetId(null);
    }
  };

  const isCustomActive = themeId === "custom";

  const handleOpenCustomPicker = () => {
    setCustomColor("#6366f1");
    setCustomError(null);
    setActivePickerTab("picker");
    setCustomPickerOpen(true);
  };

  const handleHexInput = (value: string) => {
    // Auto-prepend # if missing
    const v = value.startsWith("#") ? value : `#${value}`;
    setCustomColor(v);
    setCustomError(null);
  };

  const handleConfirmCustom = () => {
    const preset = generateCustomTheme(customColor);
    if (!preset) {
      setCustomError("Invalid hex color");
      return;
    }
    setCustomPickerOpen(false);
    void handlePresetSelection(preset);
  };

  // Live preview of the custom theme
  const customPreview = useMemo(() => generateCustomTheme(customColor), [customColor]);

  return (
    <AdminPage description="Choose a theme preset that updates instantly for all users.">
      {/* Preset grid */}
      <div className="border border-border/60 border-l-2 border-l-primary/40 bg-card shadow-sm">
        <div className="border-b border-border/60 px-6 py-4">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">
              Theme Presets
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Apply a built-in palette. Changes propagate to all organization members.
          </p>
        </div>
        <div className="p-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {orderedThemes.map((preset) => {
              const isActive = preset.id === themeId;
              const isDefault = preset.id === DEFAULT_THEME_ID;
              const isSaving = savingPresetId === preset.id;
              const disabled =
                (savingPresetId !== null && savingPresetId !== preset.id) ||
                themeConfigLoading;

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void handlePresetSelection(preset)}
                  disabled={disabled}
                  className={`group relative w-full rounded-lg border p-4 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                    isActive
                      ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                      : "border-border/60 hover:border-primary/50 hover:bg-muted/30"
                  } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-foreground">
                        {preset.label}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {preset.description}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {isDefault && (
                        <Badge variant="secondary" className="text-[10px] uppercase">
                          Default
                        </Badge>
                      )}
                      <Badge
                        variant={isActive ? "default" : "outline"}
                        className="text-[10px]"
                      >
                        {isSaving ? "Saving…" : isActive ? "Active" : "Apply"}
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">pri</span>
                      <span
                        className="h-7 w-7 rounded border border-border/60 shadow-sm transition-transform group-hover:scale-105"
                        style={{ backgroundColor: `hsl(${preset.light.primary})` }}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">bg</span>
                      <span
                        className="h-7 w-7 rounded border border-border/60 shadow-sm transition-transform group-hover:scale-105"
                        style={{ backgroundColor: `hsl(${preset.light.background})` }}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">dk</span>
                      <span
                        className="h-7 w-7 rounded border border-border/60 shadow-sm transition-transform group-hover:scale-105"
                        style={{ backgroundColor: `hsl(${preset.dark.primary})` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}

            {/* Custom theme card */}
            <button
              type="button"
              onClick={handleOpenCustomPicker}
              disabled={savingPresetId !== null || themeConfigLoading}
              className={`group relative w-full rounded-lg border-2 border-dashed p-4 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                isCustomActive
                  ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                  : "border-border/40 hover:border-primary/50 hover:bg-muted/30"
              } ${savingPresetId !== null || themeConfigLoading ? "cursor-not-allowed opacity-50" : ""}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    Custom
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Define your own brand palette
                  </p>
                </div>
                <Badge
                  variant={isCustomActive ? "default" : "outline"}
                  className="text-[10px]"
                >
                  {savingPresetId === "custom" ? "Saving…" : isCustomActive ? "Active" : "Create"}
                </Badge>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <div
                  className="h-7 w-7 rounded border-2 border-dashed border-border/60 transition-transform group-hover:scale-105"
                  style={{ backgroundColor: customColor }}
                />
                <span className="text-xs text-muted-foreground">
                  {customColor}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-1 text-xs text-primary">
                <Plus className="h-3 w-3" />
                <span>Configure</span>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Interface style — global component-skin switch (neobrutalism CSS skin) */}
      <div className="border border-border/60 border-l-2 border-l-primary/40 bg-card shadow-sm">
        <div className="border-b border-border/60 px-6 py-4">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">
              Interface Style
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Toggle neobrutalism component styling — bold 2px borders, hard offset shadows, square
            corners. Applies on top of the selected color preset for all users.
          </p>
        </div>
        <div className="flex items-center justify-between gap-4 p-6">
          <div>
            <p className="text-sm font-medium text-foreground">
              {uiStyle === "neobrutalism" ? "Neobrutalism" : "Default"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {uiStyle === "neobrutalism"
                ? "Hard-edged skin active. The active color palette still drives all accent colors."
                : "Standard soft geometry and borders."}
            </p>
          </div>
          <Switch
            checked={uiStyle === "neobrutalism"}
            onCheckedChange={(checked) => void handleUiStyleToggle(checked ? "neobrutalism" : "default")}
            disabled={savingStyle}
            aria-label="Toggle neobrutalism interface style"
          />
        </div>
      </div>

      {/* Saved custom presets — a named library, separate from the single "active custom"
          slot above. Save one from the custom color picker's "save_as_preset" action. */}
      <div className="border border-border/60 border-l-2 border-l-primary/40 bg-card shadow-sm">
        <div className="border-b border-border/60 px-6 py-4">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">
              Saved Custom Presets
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Save multiple custom palettes and switch between them. Create one via the Custom
            card above.
          </p>
        </div>
        <div className="p-6">
          {brandLoading ? (
            <p className="text-xs text-muted-foreground">loading…</p>
          ) : customPresets.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No saved presets yet. Open the Custom card, pick colors, then
              Save as preset.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {customPresets.map((preset) => {
                const isApplying = applyingPresetId === preset.id;
                const isDeleting = deletingPresetId === preset.id;
                const busy = isApplying || isDeleting;
                return (
                  <div
                    key={preset.id}
                    className="border border-border/60 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="truncate text-sm font-semibold text-foreground">
                        {preset.label}
                      </h4>
                      <div className="flex shrink-0 gap-1">
                        <span
                          className="h-6 w-6 rounded border border-border/60"
                          style={{ backgroundColor: `hsl(${preset.light.primary ?? "0 0% 50%"})` }}
                        />
                        <span
                          className="h-6 w-6 rounded border border-border/60"
                          style={{ backgroundColor: `hsl(${preset.dark.primary ?? "0 0% 50%"})` }}
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleApplyPreset(preset)}
                        disabled={busy}
                        className="flex-1 text-xs"
                      >
                        {isApplying ? "applying..." : "apply"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeletePreset(preset)}
                        disabled={busy}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Brand identity — logo/favicon/site name, stored alongside the color config. */}
      <div className="border border-border/60 border-l-2 border-l-primary/40 bg-card shadow-sm">
        <div className="border-b border-border/60 px-6 py-4">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">
              Brand Identity
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Site name, logo, and favicon shown across the platform.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-3">
          {/* Site name */}
          <div className="grid gap-2">
            <Label htmlFor="brand-site-name" className="text-xs uppercase tracking-wide">
              Site Name
            </Label>
            <div className="flex gap-2">
              <Input
                id="brand-site-name"
                value={siteName}
                onValueChange={setSiteName}
                placeholder="e.g. SkyPanel"
                disabled={brandLoading || savingSiteName}
                className="text-sm"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleSaveSiteName}
                disabled={brandLoading || savingSiteName}
                className="text-xs"
              >
                {savingSiteName ? "saving..." : "save"}
              </Button>
            </div>
          </div>

          {/* Logo */}
          <div className="grid gap-2">
            <Label className="text-xs uppercase tracking-wide">Logo</Label>
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border/60 bg-muted/30">
                {logoUrl ? (
                  <img src={logoUrl} alt="Site logo" className="h-full w-full object-contain" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={handleLogoChange}
                    disabled={uploadingLogo}
                  />
                  <Button type="button" size="sm" variant="outline" asChild disabled={uploadingLogo} className="text-xs">
                    <span>
                      <Upload className="mr-1.5 h-3 w-3" />
                      {uploadingLogo ? "uploading..." : logoUrl ? "replace" : "upload"}
                    </span>
                  </Button>
                </label>
                {logoUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleLogoRemove}
                    disabled={uploadingLogo}
                    className="justify-start text-xs text-destructive hover:text-destructive"
                  >
                    <X className="mr-1.5 h-3 w-3" />
                    remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Favicon */}
          <div className="grid gap-2">
            <Label className="text-xs uppercase tracking-wide">Favicon</Label>
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border/60 bg-muted/30">
                {faviconUrl ? (
                  <img src={faviconUrl} alt="Site favicon" className="h-8 w-8 object-contain" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground" />
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <label>
                  <input
                    type="file"
                    accept="image/png,image/x-icon,image/vnd.microsoft.icon,.png,.ico"
                    className="hidden"
                    onChange={handleFaviconChange}
                    disabled={uploadingFavicon}
                  />
                  <Button type="button" size="sm" variant="outline" asChild disabled={uploadingFavicon} className="text-xs">
                    <span>
                      <Upload className="mr-1.5 h-3 w-3" />
                      {uploadingFavicon ? "uploading..." : faviconUrl ? "replace" : "upload"}
                    </span>
                  </Button>
                </label>
                {faviconUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleFaviconRemove}
                    disabled={uploadingFavicon}
                    className="justify-start text-xs text-destructive hover:text-destructive"
                  >
                    <X className="mr-1.5 h-3 w-3" />
                    remove
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================ */}
      {/*  Custom Color Picker Dialog                                      */}
      {/* ================================================================ */}
      <Dialog open={customPickerOpen} onOpenChange={setCustomPickerOpen}>
        <DialogContent className="border-primary/20 bg-card sm:max-w-lg [&>button]:text-muted-foreground">
          <DialogHeader className="space-y-1">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Palette className="h-4 w-4 text-primary" />
              custom_theme.config
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              <span className="text-primary">$</span> Pick a primary color. Surface tokens inherit from mono baseline.
            </p>
          </DialogHeader>

          {/* Tab bar */}
          <div className="flex gap-0.5 rounded-lg border border-border/60 bg-muted/40 p-1">
            {([
              { id: "picker" as const, label: "Picker", icon: Pipette },
              { id: "hex" as const, label: "Hex", icon: Hash },
              { id: "presets" as const, label: "Swatches", icon: Palette },
            ]).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActivePickerTab(id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-all ${
                  activePickerTab === id
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="min-h-[200px] space-y-4 py-1">
            {/* Visual Picker */}
            {activePickerTab === "picker" && (
              <div className="flex flex-col items-center gap-3">
                <div className="relative w-full rounded-lg border border-border/60 overflow-hidden" style={{ height: "12rem" }}>
                  <HexColorPicker
                    color={customColor}
                    onChange={(c) => { setCustomColor(c); setCustomError(null); }}
                    style={{ width: "100%", height: "100%" }}
                  />
                </div>
                <div className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-1.5">
                  <span className="text-xs text-muted-foreground">#</span>
                  <span className="text-sm font-semibold text-foreground">{customColor.replace("#", "").toUpperCase()}</span>
                </div>
              </div>
            )}

            {/* Hex Input */}
            {activePickerTab === "hex" && (
              <div className="space-y-3">
                <label className="block text-xs text-muted-foreground">
                  <span className="text-primary">&gt;</span> Enter hex color value:
                </label>
                <div className="flex items-center gap-3">
                  <div
                    className="h-12 w-12 shrink-0 rounded-lg border border-border/60 shadow-sm"
                    style={{ backgroundColor: customColor }}
                  />
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">#</span>
                    <input
                      type="text"
                      value={customColor.replace("#", "")}
                      onChange={(e) => handleHexInput(e.target.value)}
                      className="h-10 w-full rounded-lg border border-border/60 bg-muted/30 pl-7 pr-3 text-sm text-foreground uppercase placeholder:text-muted-foreground/50 focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30"
                      placeholder="6366F1"
                      maxLength={6}
                      spellCheck={false}
                    />
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Format: 6-digit hex (e.g. 6366F1, 10B981, F43F5E)
                </p>
              </div>
            )}

            {/* Preset Swatches */}
            {activePickerTab === "presets" && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  <span className="text-primary">&gt;</span> Quick-select a brand color:
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {QUICK_COLORS.map((swatch) => {
                    const isSelected = customColor.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => { setCustomColor(swatch.hex); setCustomError(null); }}
                        className={`group flex flex-col items-center gap-1.5 rounded-lg border p-2 transition-all ${
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "border-border/40 hover:border-primary/40 hover:bg-muted/30"
                        }`}
                      >
                        <span
                          className={`h-8 w-8 rounded-md border shadow-sm transition-transform group-hover:scale-110 ${
                            isSelected ? "border-primary ring-2 ring-primary/20" : "border-border/60"
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        />
                        <span className="text-[10px] text-muted-foreground">{swatch.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Live preview */}
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
            <p className="mb-2 text-[10px] uppercase tracking-widest text-muted-foreground">
              Live Preview
            </p>
            <div className="flex items-center gap-3">
              <div className="flex flex-col items-center gap-1">
                <span className="text-[10px] text-muted-foreground">Light</span>
                <div className="flex gap-1">
                  <div
                    className="h-8 w-12 rounded-md border border-border/60 shadow-sm"
                    style={{ backgroundColor: `hsl(${customPreview?.light.primary ?? "0 0% 50%"})` }}
                  />
                  <div
                    className="h-8 w-12 rounded-md border border-border/60 shadow-sm"
                    style={{ backgroundColor: `hsl(${customPreview?.light.background ?? "0 0% 100%"})` }}
                  />
                </div>
              </div>
              <div className="h-8 w-px bg-border/40" />
              <div className="flex flex-col items-center gap-1">
                <span className="text-[10px] text-muted-foreground">Dark</span>
                <div className="flex gap-1">
                  <div
                    className="h-8 w-12 rounded-md border border-border/60 shadow-sm"
                    style={{ backgroundColor: `hsl(${customPreview?.dark.primary ?? "0 0% 50%"})` }}
                  />
                  <div
                    className="h-8 w-12 rounded-md border border-border/60 shadow-sm"
                    style={{ backgroundColor: `hsl(${customPreview?.dark.background ?? "0 0% 8%"})` }}
                  />
                </div>
              </div>
              <div className="ml-auto flex flex-col text-right">
                <span className="text-xs font-semibold text-foreground">{customColor.toUpperCase()}</span>
                <span className="text-[10px] text-muted-foreground">primary</span>
              </div>
            </div>
          </div>

          {/* Error message */}
          {customError && (
            <p className="text-xs text-destructive">
              <span className="font-semibold">!</span> {customError}
            </p>
          )}

          {/* Save the currently-picked colors as a named, reusable preset */}
          <div className="border-t border-border/60 pt-3">
            {!savePresetOpen ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSavePresetOpen(true)}
                className="text-xs"
              >
                <Save className="mr-1.5 h-3 w-3" />
                save_as_preset
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Input
                  value={presetName}
                  onValueChange={setPresetName}
                  placeholder="Preset name, e.g. Autumn Brand"
                  className="h-8 text-xs"
                  disabled={savingPreset}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={savingPreset}
                  className="text-xs"
                  onClick={async () => {
                    const label = presetName.trim();
                    if (!label) {
                      toast.error("Enter a name for this preset");
                      return;
                    }
                    if (!customPreview) return;
                    setSavingPreset(true);
                    try {
                      const work = apiClient
                        .post<BrandThemeResponse>("/admin/theme/presets", {
                          name: label,
                          light: customPreview.light,
                          dark: customPreview.dark,
                        })
                        .then((payload) => setCustomPresets(payload?.theme?.customPresets ?? []));
                      toast.promise(work, {
                        loading: "Saving preset…",
                        success: `Saved "${label}"`,
                        error: (e: any) => e?.message || "Failed to save theme preset",
                      });
                      await work;
                      setSavePresetOpen(false);
                      setPresetName("");
                    } catch {
                      // toast.promise already surfaced the error
                    } finally {
                      setSavingPreset(false);
                    }
                  }}
                >
                  {savingPreset ? "saving..." : "save"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={savingPreset}
                  onClick={() => {
                    setSavePresetOpen(false);
                    setPresetName("");
                  }}
                  className="text-xs"
                >
                  cancel
                </Button>
              </div>
            )}
    </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setCustomPickerOpen(false)}
              className="text-xs"
            >
              cancel
            </Button>
            <Button onClick={handleConfirmCustom} className="text-xs">
              <Palette className="mr-1.5 h-3 w-3" />
              apply_theme
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
};

export default AdminThemeSection;
