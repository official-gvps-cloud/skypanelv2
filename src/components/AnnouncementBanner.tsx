import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import {
  X,
  Info,
  AlertTriangle,
  CheckCircle,
  Wrench,
  AlertOctagon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";

interface Announcement {
  id: string;
  title: string;
  message: string;
  type: string;
  target_audience: string;
  is_dismissable: boolean;
  priority: number;
}

const STORAGE_KEY = "skypanelv2:dismissed-announcements";
const CACHE_KEY = "skypanelv2:cached-announcements";
export const ANNOUNCEMENT_DISMISSED_EVENT = "skypanelv2:announcement-dismissed";

/**
 * Type → strip styles. Pattern adapted from @7ovr/announcement-3 (primary bar +
 * dismiss), with semantic colors per announcement type instead of a single brand fill.
 */
const TYPE_STYLES: Record<string, string> = {
  info: "border-primary/20 bg-primary text-primary-foreground",
  warning:
    "border-amber-600/30 bg-amber-500 text-white dark:border-amber-500/40 dark:bg-amber-600",
  success:
    "border-emerald-700/30 bg-emerald-600 text-white dark:border-emerald-500/40 dark:bg-emerald-700",
  maintenance:
    "border-orange-600/30 bg-orange-500 text-white dark:border-orange-500/40 dark:bg-orange-600",
  urgent:
    "border-destructive/30 bg-destructive text-white dark:border-red-500/40",
};

const TYPE_ICON_BTN: Record<string, string> = {
  info: "hover:bg-primary-foreground/10 hover:text-primary-foreground",
  warning: "hover:bg-white/15 hover:text-white",
  success: "hover:bg-white/15 hover:text-white",
  maintenance: "hover:bg-white/15 hover:text-white",
  urgent: "hover:bg-white/15 hover:text-white",
};

const TYPE_MUTED: Record<string, string> = {
  info: "text-primary-foreground/80",
  warning: "text-white/85",
  success: "text-white/85",
  maintenance: "text-white/85",
  urgent: "text-white/85",
};

const TYPE_ICONS: Record<string, LucideIcon> = {
  info: Info,
  warning: AlertTriangle,
  success: CheckCircle,
  maintenance: Wrench,
  urgent: AlertOctagon,
};

export function getDismissedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function addDismissedId(id: string) {
  const dismissed = getDismissedIds();
  dismissed.add(id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...dismissed]));
  window.dispatchEvent(
    new CustomEvent(ANNOUNCEMENT_DISMISSED_EVENT, { detail: { id } }),
  );
}

function getCachedAnnouncements(): Announcement[] {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Announcement[];
  } catch {
    return [];
  }
}

function setCachedAnnouncements(announcements: Announcement[]) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(announcements));
  } catch {
    // sessionStorage may be unavailable in private browsing
  }
}

/** Minimal shape needed to render one banner row — used by both the live banner and the
 * admin create/edit dialog's live preview (src/components/admin/AnnouncementsManager.tsx). */
export interface AnnouncementPreviewData {
  id: string;
  title: string;
  message: string;
  type: string;
  is_dismissable: boolean;
}

/** The actual visual row (icon + title + message + optional dismiss button), extracted so the
 * admin preview renders exactly what customers will see instead of a "close visual copy" that
 * can drift out of sync. `onDismiss` is optional — the admin preview passes none, so clicking
 * the dismiss button there is a no-op. */
export const AnnouncementPreviewRow: React.FC<{
  announcement: AnnouncementPreviewData;
  onDismiss?: () => void;
  className?: string;
}> = ({ announcement, onDismiss, className }) => {
  const Icon = TYPE_ICONS[announcement.type] || Info;
  const typeKey = TYPE_STYLES[announcement.type] ? announcement.type : "info";

  return (
    <div
      role="banner"
      aria-live="polite"
      className={cn(
        "flex w-full items-center gap-3 border-b px-4 py-2.5 text-sm shadow-sm",
        TYPE_STYLES[typeKey],
        className
      )}
    >
      <Icon className="hidden size-4 shrink-0 sm:block" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate font-medium">
        <span className="font-semibold">{announcement.title || "Announcement title"}</span>
        {announcement.message ? (
          <>
            {" "}
            <span className={cn("font-normal", TYPE_MUTED[typeKey])}>
              {announcement.message}
            </span>
          </>
        ) : null}
      </p>
      {announcement.is_dismissable && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss announcement"
          onClick={() => onDismiss?.()}
          className={cn(
            "-mr-1 shrink-0 text-current",
            TYPE_ICON_BTN[typeKey]
          )}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
};

interface AnnouncementBannerProps {
  topOffset?: number;
}

export const AnnouncementBanner: React.FC<AnnouncementBannerProps> = ({
  topOffset = 0,
}) => {
  const [announcements, setAnnouncements] = useState<Announcement[]>(() => {
    const cached = getCachedAnnouncements();
    if (cached.length > 0) {
      const dismissed = getDismissedIds();
      return cached.filter((a) => !dismissed.has(a.id));
    }
    return [];
  });
  const containerRef = useRef<HTMLDivElement>(null);
  // Rotation: we show one announcement at a time and cycle through the active
  // set (ordered by priority DESC, created_at DESC — exactly as the API returns).
  const [currentIndex, setCurrentIndex] = useState(0);
  const pausedRef = useRef(false);

  const fetchAnnouncements = useCallback(async () => {
    try {
      const data = await apiClient.get<{ announcements: Announcement[] }>("/announcements");
      if (data.announcements) {
        const dismissed = getDismissedIds();
        const filtered = (data.announcements as Announcement[]).filter(
          (a) => !dismissed.has(a.id)
        );
        setAnnouncements(filtered);
        setCachedAnnouncements(filtered);
      }
    } catch {
      // Silently fail — announcements are non-critical
    }
  }, []);

  useEffect(() => {
    fetchAnnouncements();
  }, [fetchAnnouncements]);

  useEffect(() => {
    const onDismissed = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      setAnnouncements((prev) => {
        const updated = prev.filter((a) => a.id !== id);
        if (updated.length === prev.length) return prev;
        setCachedAnnouncements(updated);
        return updated;
      });
    };
    window.addEventListener(ANNOUNCEMENT_DISMISSED_EVENT, onDismissed);
    return () => {
      window.removeEventListener(ANNOUNCEMENT_DISMISSED_EVENT, onDismissed);
    };
  }, []);

  // Keep currentIndex valid when the active set shrinks (dismissal/refetch
  // removing items). With one or zero left there's nothing to rotate through.
  useEffect(() => {
    if (currentIndex >= announcements.length && announcements.length > 0) {
      setCurrentIndex(0);
    }
  }, [currentIndex, announcements.length]);

  // Rotate through the active announcements every 6s. Only needed when more
  // than one is active; hovering the banner pauses the cycle.
  useEffect(() => {
    if (announcements.length <= 1) return;
    const ROTATE_MS = 6000;
    const id = window.setInterval(() => {
      if (pausedRef.current) return;
      setCurrentIndex((i) => (i + 1) % announcements.length);
    }, ROTATE_MS);
    return () => window.clearInterval(id);
  }, [announcements.length]);

  useLayoutEffect(() => {
    // No-banner path: the only thing we ever write to the var is "0px".
    // We intentionally do NOT call applyHeight / read getBoundingClientRect
    // here so a missed container ref or transient state can never leak a
    // non-zero value into the document.
    if (announcements.length === 0) {
      document.documentElement.style.setProperty(
        "--announcement-banner-height",
        "0px",
      );
      return;
    }

    const el = containerRef.current;
    if (!el) {
      document.documentElement.style.setProperty(
        "--announcement-banner-height",
        "0px",
      );
      return;
    }

    const applyHeight = (height: number) => {
      document.documentElement.style.setProperty(
        "--announcement-banner-height",
        `${height}px`,
      );
    };

    // Use the border-box height (matches getBoundingClientRect below), not
    // entry.contentRect — contentRect excludes padding/border, which was
    // under-reporting the banner's real height (px-4 py-2.5 border-b) and
    // making the sticky topbar overlap the banner on guest pages (#149).
    const observer = new ResizeObserver(() => {
      applyHeight(el.getBoundingClientRect().height);
    });
    observer.observe(el);
    applyHeight(el.getBoundingClientRect().height);

    // Pair the set+reset: whenever this effect re-runs (dep change) or the
    // component unmounts, disconnect the observer AND reset the var to 0.
    return () => {
      observer.disconnect();
      document.documentElement.style.setProperty(
        "--announcement-banner-height",
        "0px",
      );
    };
  }, [announcements.length]);

  if (announcements.length === 0) return null;

  const handleDismiss = (id: string, isDismissable: boolean) => {
    if (!isDismissable) return;
    addDismissedId(id);
  };

  // Show one announcement at a time; rotate through the rest on an interval.
  const current =
    announcements[Math.min(currentIndex, announcements.length - 1)];

  return (
    <div
      ref={containerRef}
      className="fixed left-0 right-0 z-[45] w-full animate-in fade-in-0 duration-300"
      style={{ top: topOffset }}
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
    >
      <AnnouncementPreviewRow
        // `key` forces a remount on each rotation so the fade-in replays
        // between announcements (a crossfade, not a vertical drop).
        key={current.id}
        announcement={current}
        onDismiss={() => handleDismiss(current.id, current.is_dismissable)}
        className="animate-in fade-in-0 duration-300"
      />
    </div>
  );
};
