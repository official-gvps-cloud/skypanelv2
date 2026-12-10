import { useCallback, useEffect, useState } from "react";
import { Loader2, Paintbrush, Plus, Search } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WordPressCatalogItem, WordPressCatalogResponse } from "./types";
import { formatCatalogMetric } from "./utils";

interface ThemeStoreDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Installs by WordPress.org slug; resolves true on success (closes the dialog). */
  onInstall: (slug: string) => Promise<boolean>;
}

/**
 * WordPress.org theme browser. Catalog search + pagination hit the existing
 * `/hosting/wordpress/catalog/themes` proxy; installing calls back into the
 * toolkit's install handler. Cards are screenshot-led like wp-admin's
 * Appearance → Add New Theme.
 */
export function ThemeStoreDialog({ open, onOpenChange, onInstall }: ThemeStoreDialogProps) {
  const [search, setSearch] = useState("");
  const [slug, setSlug] = useState("");
  const [catalog, setCatalog] = useState<WordPressCatalogItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);

  const loadCatalog = useCallback(async (nextSearch: string, nextPage: number) => {
    setCatalogLoading(true);
    try {
      const params = new URLSearchParams({ search: nextSearch, page: String(nextPage), perPage: "12" });
      const data = await apiClient.get<WordPressCatalogResponse>(`/hosting/wordpress/catalog/themes?${params.toString()}`);
      setCatalog(data.items ?? []);
      setPage(data.page ?? nextPage);
      setPages(data.pages ?? 0);
    } catch (err) {
      toast.errorDescribed("Failed to search WordPress themes", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  // Fresh first page whenever the dialog opens.
  useEffect(() => {
    if (open) {
      setSearch("");
      setSlug("");
      void loadCatalog("", 1);
    }
  }, [open, loadCatalog]);

  const handleInstall = async (selectedSlug: string) => {
    const trimmed = selectedSlug.trim();
    if (!trimmed || installingSlug) return;
    setInstallingSlug(trimmed);
    try {
      const success = await onInstall(trimmed);
      if (success) onOpenChange(false);
    } finally {
      setInstallingSlug(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Install Theme</DialogTitle>
          <DialogDescription>Search the official WordPress.org theme directory or install by exact slug.</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 py-2">
          <div className="flex gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search themes, e.g. blog or ecommerce"
              onKeyDown={(event) => {
                if (event.key === "Enter") void loadCatalog(search, 1);
              }}
            />
            <Button variant="outline" onClick={() => void loadCatalog(search, 1)} disabled={catalogLoading}>
              {catalogLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </Button>
          </div>
          {/* Native scroll, not ScrollArea: the Radix viewport's h-full can't
              resolve against a max-height flex dialog, so it never clips. */}
          {catalogLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading theme directory...
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {catalog.map((theme) => {
                  const busy = installingSlug === theme.slug;
                  return (
                    <div key={theme.slug} className="overflow-hidden rounded-lg border ring-1 ring-foreground/5">
                      {theme.imageUrl ? (
                        <img src={theme.imageUrl} alt="" loading="lazy" className="aspect-[4/3] w-full bg-muted/40 object-cover" />
                      ) : (
                        <div className="flex aspect-[4/3] items-center justify-center bg-muted/40">
                          <Paintbrush className="h-10 w-10 text-muted-foreground" />
                        </div>
                      )}
                      <div className="space-y-2 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="line-clamp-1 text-sm font-medium" title={theme.name || theme.slug}>
                              {theme.name || theme.slug}
                            </h3>
                            <p className="text-xs text-muted-foreground">{theme.slug}{theme.version ? ` · v${theme.version}` : ""}</p>
                          </div>
                          <Button size="sm" className="shrink-0" onClick={() => void handleInstall(theme.slug)} disabled={installingSlug !== null}>
                            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
                            Install
                          </Button>
                        </div>
                        {theme.shortDescription && <p className="line-clamp-2 text-xs text-muted-foreground">{theme.shortDescription}</p>}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          {theme.author && <span className="truncate">{theme.author}</span>}
                          {formatCatalogMetric(theme.downloads) && (
                            <Badge variant="outline" className="text-[10px] px-1.5">
                              {formatCatalogMetric(theme.downloads)} downloads
                            </Badge>
                          )}
                          {theme.lastUpdated && <span>Updated {theme.lastUpdated}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {catalog.length === 0 && (
                  <div className="col-span-full rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    No themes found. Try another search or install by slug below.
                  </div>
                )}
              </div>
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Page {page} of {pages}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1 || catalogLoading} onClick={() => void loadCatalog(search, page - 1)}>Previous</Button>
                <Button variant="outline" size="sm" disabled={page >= pages || catalogLoading} onClick={() => void loadCatalog(search, page + 1)}>Next</Button>
              </div>
            </div>
          )}
          <div className="space-y-2 rounded-lg border p-3">
            <Label>Install by slug</Label>
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="twentytwentyfour" />
            <p className="text-xs text-muted-foreground">Use this for an exact WordPress.org theme slug.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button size="sm" onClick={() => void handleInstall(slug)} disabled={installingSlug !== null || !slug.trim()}>
            {installingSlug === slug.trim() ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : null}
            Install
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
