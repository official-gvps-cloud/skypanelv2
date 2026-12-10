import { useState } from "react";
import { Download, Loader2, Plus, Puzzle, Trash2 } from "lucide-react";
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
import type { WordPressPlugin } from "./types";
import type { WordPressToolkit } from "./useWordPressToolkit";
import { pluginNameToSlug } from "./utils";
import { PluginStoreDialog } from "./PluginStoreDialog";

/**
 * Installed-plugins card grid: WordPress.org icon per plugin (resolved via the
 * artwork lookup), activate/auto-update switches, update-available badges, and
 * delete. Installing opens {@link PluginStoreDialog}.
 */
export function PluginsTab({ toolkit }: { toolkit: WordPressToolkit }) {
  const { plugins, pluginArtwork, loading, actionLoading } = toolkit;
  const [storeOpen, setStoreOpen] = useState(false);

  const updatesAvailable = plugins.filter((plugin) => plugin.update === "available").length;

  if (loading && plugins.length === 0) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-32 rounded-lg" />
        ))}
      </div>
    );
  }

  if (!loading && plugins.length === 0) {
    return (
      <>
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-10 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Puzzle className="h-8 w-8" />
            </EmptyMedia>
            <EmptyTitle>No plugins installed</EmptyTitle>
            <EmptyDescription>
              Extend this WordPress site from the official WordPress.org plugin directory.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setStoreOpen(true)}>
              <Plus className="h-3 w-3 mr-1.5" />Install Plugin
            </Button>
          </EmptyContent>
        </Empty>
        <PluginStoreDialog open={storeOpen} onOpenChange={setStoreOpen} onInstall={toolkit.installPlugin} />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {plugins.length} {plugins.length === 1 ? "plugin" : "plugins"} installed
          {updatesAvailable > 0 ? ` · ${updatesAvailable} update${updatesAvailable === 1 ? "" : "s"} available` : ""}
        </p>
        <Button variant="outline" size="sm" onClick={() => setStoreOpen(true)}>
          <Plus className="h-3 w-3 mr-1.5" />Install Plugin
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {plugins.map((plugin) => (
          <PluginCard
            key={plugin.name}
            plugin={plugin}
            artwork={pluginArtwork[pluginNameToSlug(plugin.name)]}
            busy={actionLoading === `plugin-${plugin.name}`}
            updateBusy={actionLoading === `plugin-version-${plugin.name}`}
            onToggleActive={(checked) => void toolkit.updatePluginSettings(plugin.name, { status: checked ? "active" : "inactive" })}
            onToggleAutoUpdate={(checked) => void toolkit.updatePluginSettings(plugin.name, { autoUpdate: checked ? "enabled" : "disabled" })}
            onUpdateVersion={() => void toolkit.updatePluginVersion(plugin.name)}
            onDelete={() => void toolkit.deletePlugin(plugin.name)}
          />
        ))}
      </div>

      <PluginStoreDialog open={storeOpen} onOpenChange={setStoreOpen} onInstall={toolkit.installPlugin} />
    </div>
  );
}

interface PluginCardProps {
  plugin: WordPressPlugin;
  artwork?: { imageUrl?: string | null; author?: string | null; name?: string };
  busy: boolean;
  updateBusy: boolean;
  onToggleActive: (checked: boolean) => void;
  onToggleAutoUpdate: (checked: boolean) => void;
  onUpdateVersion: () => void;
  onDelete: () => void;
}

function PluginCard({
  plugin,
  artwork,
  busy,
  updateBusy,
  onToggleActive,
  onToggleAutoUpdate,
  onUpdateVersion,
  onDelete,
}: PluginCardProps) {
  const isActive = plugin.status === "active";
  const autoUpdateEnabled = plugin.autoUpdate === "enabled";
  const hasUpdate = plugin.update === "available";
  const displayName = plugin.title || artwork?.name || plugin.name;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/5">
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40">
          {artwork?.imageUrl ? (
            <img src={artwork.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <Puzzle className="h-6 w-6 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="truncate text-sm font-medium" title={plugin.name}>{displayName}</h4>
            {isActive ? (
              <Badge variant="default" className="text-[10px] px-1.5">Active</Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] px-1.5">Inactive</Badge>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {plugin.version ? `v${plugin.version}` : null}
            {plugin.version && artwork?.author ? " · " : null}
            {artwork?.author ? artwork.author : null}
            {!plugin.version && !artwork?.author ? plugin.name : null}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t pt-3">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          Active
          <Switch checked={isActive} disabled={busy} onCheckedChange={onToggleActive} />
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          Auto-update
          <Switch checked={autoUpdateEnabled} disabled={busy} onCheckedChange={onToggleAutoUpdate} />
        </label>
      </div>

      <div className="flex items-center justify-end gap-1.5 border-t pt-3">
        {hasUpdate && (
          <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onUpdateVersion} disabled={updateBusy || busy}>
            {updateBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
            <span className="ml-1">Update</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0 text-destructive hover:text-destructive"
          onClick={onDelete}
          disabled={busy || updateBusy}
          title="Delete plugin"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}
