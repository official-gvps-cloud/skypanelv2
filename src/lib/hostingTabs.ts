import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Bot,
  Clock,
  Database,
  Globe,
  Key,
  LayoutDashboard,
  Mail,
  Puzzle,
  Server,
  Shield,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { apiClient } from "@/lib/api";

export interface HostingTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
}

export interface HostingTabGroup {
  label: string | null;
  tabIds: string[];
}

/**
 * Shared hosting-service tab definitions. Consumed by both HostingDetail
 * (renders the active tab) and AppSidebar (renders the Web Hosting rail's
 * secondary panel) so the two never drift. OpenClaw stays in HOSTING_TABS
 * for leftover /openclaw URLs; it is not a sidebar leaf.
 */
export const HOSTING_TABS: HostingTabItem[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "web", label: "Web", icon: Globe },
  { id: "dns", label: "DNS", icon: Server },
  { id: "email", label: "Email", icon: Mail },
  { id: "ftp", label: "FTP", icon: Users },
  { id: "ssl", label: "SSL", icon: Shield },
  { id: "database", label: "Database", icon: Database },
  { id: "apps", label: "Apps", icon: Puzzle },
  { id: "openclaw", label: "OpenClaw", icon: Bot },
  { id: "runtime", label: "Runtime", icon: Zap },
  { id: "backups", label: "Backups", icon: Archive },
  { id: "cron", label: "Cron", icon: Clock },
  { id: "ssh", label: "SSH", icon: Key },
];

export const HOSTING_TAB_GROUPS: HostingTabGroup[] = [
  { label: null, tabIds: ["overview"] },
  { label: "Site", tabIds: ["web", "apps", "runtime"] },
  { label: "Mail & DNS", tabIds: ["email", "dns", "ssl"] },
  { label: "Data", tabIds: ["database", "backups"] },
  { label: "Access", tabIds: ["ftp", "ssh", "cron"] },
];

const OPENCLAW_INSTALL_POLL_MS = 10_000;

/**
 * Whether Enhance lists an installed OpenClaw app on this website.
 * Starts false so a fresh purchase never flashes the chat button. When
 * `pollUntilInstalled` is set (OpenClaw plans), re-check Enhance until the
 * app appears. Apps tab reloads via `reloadOpenclawInstalled` after install.
 */
export function useOpenclawInstalled(
  subscriptionId: string | undefined,
  options?: { pollUntilInstalled?: boolean },
) {
  const pollUntilInstalled = options?.pollUntilInstalled === true;
  const [installed, setInstalled] = useState(false);
  const [loading, setLoading] = useState(() => Boolean(subscriptionId));

  const reload = useCallback(async () => {
    if (!subscriptionId) {
      setInstalled(false);
      setLoading(false);
      return false;
    }
    try {
      const data = await apiClient.get<{ apps?: Array<{ app: string }> }>(
        `/hosting/apps/${subscriptionId}/apps`,
      );
      const next = (data?.apps ?? []).some((a) => String(a.app ?? "").toLowerCase() === "openclaw");
      setInstalled(next);
      return next;
    } catch {
      setInstalled(false);
      return false;
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    setInstalled(false);
    setLoading(Boolean(subscriptionId));
    void reload();
  }, [reload, subscriptionId]);

  useEffect(() => {
    if (!subscriptionId || !pollUntilInstalled || installed) return;
    const interval = window.setInterval(() => {
      void reload();
    }, OPENCLAW_INSTALL_POLL_MS);
    return () => window.clearInterval(interval);
  }, [subscriptionId, pollUntilInstalled, installed, reload]);

  return {
    openclawInstalled: installed,
    openclawInstalledLoading: loading,
    reloadOpenclawInstalled: reload,
  };
}

const FIRST_BACKUP_POLL_MS = 30_000;

type FirstBackupListener = (id: string, ready: boolean) => void;

/** Shared across AppSidebar + HostingDetail so SSH gating cannot drift. */
const firstBackupReady = new Map<string, boolean>();
const firstBackupListeners = new Set<FirstBackupListener>();

function publishFirstBackup(subscriptionId: string, ready: boolean) {
  firstBackupReady.set(subscriptionId, ready);
  for (const listener of firstBackupListeners) {
    listener(subscriptionId, ready);
  }
}

/** Authoritative gate update from backup lists, Backups tab, or SSH 409. */
export function setHostingFirstBackup(subscriptionId: string, ready: boolean) {
  publishFirstBackup(subscriptionId, ready);
}

export function isSshAwaitingFirstBackup(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { status?: unknown; code?: unknown };
  return err.status === 409 && err.code === "ssh_awaiting_first_backup";
}

function cachedFirstBackup(subscriptionId: string | undefined): boolean {
  return subscriptionId ? firstBackupReady.get(subscriptionId) === true : false;
}

/**
 * Whether Enhance has at least one restorable backup for this website.
 * Hosting SSH is hidden until this is true (Enhance 500s on SSH keys before
 * the first backup completes). Starts false so a fresh site never flashes SSH.
 *
 * Polls every 30s while locked, and listens for `hosting:backups-changed`
 * (dispatched by the Backups tab after a list refresh) so a manual backup
 * unlocks SSH immediately. Instances share ready state per subscription.
 */
export function useHostingFirstBackup(subscriptionId: string | undefined) {
  const [hasFirstBackup, setHasFirstBackup] = useState(() => cachedFirstBackup(subscriptionId));
  const [firstBackupLoading, setFirstBackupLoading] = useState(
    () => Boolean(subscriptionId) && !cachedFirstBackup(subscriptionId),
  );
  const fetchGeneration = useRef(0);

  const reload = useCallback(async (): Promise<boolean | null> => {
    if (!subscriptionId) {
      fetchGeneration.current += 1;
      setHasFirstBackup(false);
      setFirstBackupLoading(false);
      return false;
    }
    const generation = ++fetchGeneration.current;
    if (!cachedFirstBackup(subscriptionId)) {
      setFirstBackupLoading(true);
    }
    try {
      const data = await apiClient.get<{ backups?: Array<{ canRestore?: boolean }> }>(
        `/hosting/backups/${subscriptionId}/backups`,
      );
      if (generation !== fetchGeneration.current) {
        return cachedFirstBackup(subscriptionId);
      }
      const ready = (data?.backups ?? []).some((backup) => backup.canRestore === true);
      setHasFirstBackup(ready);
      publishFirstBackup(subscriptionId, ready);
      return ready;
    } catch {
      if (generation !== fetchGeneration.current) {
        return cachedFirstBackup(subscriptionId);
      }
      // A failed list cannot prove backups disappeared — keep any cached unlock.
      setHasFirstBackup(cachedFirstBackup(subscriptionId));
      return null;
    } finally {
      if (generation === fetchGeneration.current) {
        setFirstBackupLoading(false);
      }
    }
  }, [subscriptionId]);

  useEffect(() => {
    const cached = cachedFirstBackup(subscriptionId);
    setHasFirstBackup(cached);
    setFirstBackupLoading(Boolean(subscriptionId) && !cached);
    void reload();
  }, [reload, subscriptionId]);

  useEffect(() => {
    const listener: FirstBackupListener = (id, ready) => {
      if (id !== subscriptionId) return;
      setHasFirstBackup(ready);
      setFirstBackupLoading(false);
    };
    firstBackupListeners.add(listener);
    return () => {
      firstBackupListeners.delete(listener);
    };
  }, [subscriptionId]);

  useEffect(() => {
    if (!subscriptionId || hasFirstBackup) return;
    const interval = window.setInterval(() => {
      void reload();
    }, FIRST_BACKUP_POLL_MS);
    return () => window.clearInterval(interval);
  }, [subscriptionId, hasFirstBackup, reload]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{
        subscriptionId?: string;
        hasFirstBackup?: boolean;
      }>).detail;
      if (!subscriptionId || detail?.subscriptionId !== subscriptionId) {
        return;
      }
      if (typeof detail.hasFirstBackup === "boolean") {
        fetchGeneration.current += 1;
        setHasFirstBackup(detail.hasFirstBackup);
        publishFirstBackup(subscriptionId, detail.hasFirstBackup);
        setFirstBackupLoading(false);
        return;
      }
      void reload();
    };
    window.addEventListener("hosting:backups-changed", handler);
    return () => window.removeEventListener("hosting:backups-changed", handler);
  }, [reload, subscriptionId]);

  return { hasFirstBackup, firstBackupLoading, reloadFirstBackup: reload };
}

/** Lucide icon per tab id (for sidebar rendering without a tab lookup). */
export function getHostingTabIcon(id: string): LucideIcon | undefined {
  return HOSTING_TABS.find((t) => t.id === id)?.icon;
}
