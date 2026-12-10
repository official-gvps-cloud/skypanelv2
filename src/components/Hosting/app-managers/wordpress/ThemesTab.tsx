import { useState } from "react";
import { Check, Download, Loader2, Paintbrush, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import type { WordPressTheme } from "./types";
import type { WordPressToolkit } from "./useWordPressToolkit";
import { themeNameToSlug } from "./utils";
import { ThemeStoreDialog } from "./ThemeStoreDialog";

/**
 * Installed-themes card grid: WordPress.org screenshot per theme (resolved via
 * the artwork lookup), activate/auto-update/update/delete actions — mirroring
 * wp-admin's Appearance → Themes. Installing opens {@link ThemeStoreDialog}.
 */
export function ThemesTab({ toolkit }: { toolkit: WordPressToolkit }) {
  const { themes, themeArtwork, loading, actionLoading } = toolkit;
  const [storeOpen, setStoreOpen] = useState(false);

  const updatesAvailable = themes.filter((theme) => theme.update === "available").length;
  const activeCount = themes.filter((theme) => theme.status === "active").length;

  if (loading && themes.length === 0) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="aspect-[4/3] rounded-lg" />
        ))}
      </div>
    );
  }

  if (!loading && themes.length === 0) {
    return (
      <>
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-10 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Paintbrush className="h-8 w-8" />
            </EmptyMedia>
            <EmptyTitle>No themes installed</EmptyTitle>
            <EmptyDescription>
              Give this WordPress site a new look from the official WordPress.org theme directory.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setStoreOpen(true)}>
              <Plus className="h-3 w-3 mr-1.5" />Install Theme
            </Button>
          </EmptyContent>
        </Empty>
        <ThemeStoreDialog open={storeOpen} onOpenChange={setStoreOpen} onInstall={toolkit.installTheme} />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {themes.length} {themes.length === 1 ? "theme" : "themes"} installed · {activeCount} active
          {updatesAvailable > 0 ? ` · ${updatesAvailable} update${updatesAvailable === 1 ? "" : "s"} available` : ""}
        </p>
        <Button variant="outline" size="sm" onClick={() => setStoreOpen(true)}>
          <Plus className="h-3 w-3 mr-1.5" />Install Theme
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {themes.map((theme) => (
          <ThemeCard
            key={theme.name}
            theme={theme}
            artwork={themeArtwork[themeNameToSlug(theme.name)]}
            busy={actionLoading === `theme-${theme.name}`}
            autoUpdateBusy={actionLoading === `theme-auto-${theme.name}`}
            updateBusy={actionLoading === `theme-update-${theme.name}`}
            onActivate={() => void toolkit.activateTheme(theme.name)}
            onToggleAutoUpdate={(checked) => void toolkit.toggleThemeAutoUpdate(theme.name, checked)}
            onUpdateVersion={() => void toolkit.updateThemeVersion(theme.name)}
            onDelete={() => void toolkit.deleteTheme(theme.name)}
          />
        ))}
      </div>

      <ThemeStoreDialog open={storeOpen} onOpenChange={setStoreOpen} onInstall={toolkit.installTheme} />
    </div>
  );
}

interface ThemeCardProps {
  theme: WordPressTheme;
  artwork?: { imageUrl?: string | null; name?: string };
  busy: boolean;
  autoUpdateBusy: boolean;
  updateBusy: boolean;
  onActivate: () => void;
  onToggleAutoUpdate: (checked: boolean) => void;
  onUpdateVersion: () => void;
  onDelete: () => void;
}

function ThemeCard({
  theme,
  artwork,
  busy,
  autoUpdateBusy,
  updateBusy,
  onActivate,
  onToggleAutoUpdate,
  onUpdateVersion,
  onDelete,
}: ThemeCardProps) {
  const isActive = theme.status === "active";
  const autoUpdateEnabled = theme.autoUpdate === "on" || theme.autoUpdate === "enabled";
  const hasUpdate = theme.update === "available";
  const displayName = artwork?.name || theme.name;

  return (
    <div className="overflow-hidden rounded-lg border bg-card ring-1 ring-foreground/5 border-l-2 border-l-primary/40">
      <div className="relative aspect-[4/3] bg-muted/40">
        {artwork?.imageUrl ? (
          <img src={artwork.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Paintbrush className="h-10 w-10 text-muted-foreground" />
          </div>
        )}
        {isActive ? (
          <Badge variant="default" className="absolute left-2 top-2 text-[10px]">Active</Badge>
        ) : (
          <Badge variant="secondary" className="absolute left-2 top-2 text-[10px]">Inactive</Badge>
        )}
      </div>

      <div className="space-y-3 p-4">
        <div>
          <h4 className="truncate text-sm font-medium" title={theme.name}>{displayName}</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {theme.version ? `v${theme.version}` : theme.name}
            {hasUpdate ? " · update available" : ""}
          </p>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
          Auto-update
          <Switch checked={autoUpdateEnabled} disabled={autoUpdateBusy || busy} onCheckedChange={onToggleAutoUpdate} />
        </label>

        {!isActive && (
          <div className="flex items-center justify-end gap-1.5 border-t pt-3">
            {hasUpdate && (
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onUpdateVersion} disabled={updateBusy || busy}>
                {updateBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                <span className="ml-1">Update</span>
              </Button>
            )}
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onActivate} disabled={busy} title="Activate theme">
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              <span className="ml-1">Activate</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 text-destructive hover:text-destructive"
              onClick={onDelete}
              disabled={busy}
              title="Delete theme"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
