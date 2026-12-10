/**
 * Persisted "recent destinations" for the command palette.
 *
 * Mirrors the localStorage persistence pattern used by the support chat session
 * (src/hooks/useSupportChat.ts): versioned payload, soft TTL, quota-safe writes,
 * and defensive validation so corrupted/old entries never crash the palette.
 */
import { useCallback, useEffect, useState } from "react";

export const RECENT_COMMANDS_KEY = "commandPaletteRecent";
export const RECENT_COMMANDS_VERSION = 1;
export const RECENT_COMMANDS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RECENT = 8;

export interface RecentCommandEntry {
  type: string;
  label: string;
  href: string;
  timestamp: number;
}

interface PersistedRecent {
  v: typeof RECENT_COMMANDS_VERSION;
  items: RecentCommandEntry[];
  updatedAt: number;
}

function isValidEntry(value: unknown): value is RecentCommandEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as RecentCommandEntry;
  return (
    typeof entry.type === "string" &&
    typeof entry.label === "string" &&
    typeof entry.href === "string" &&
    typeof entry.timestamp === "number" &&
    Number.isFinite(entry.timestamp)
  );
}

function read(now = Date.now()): RecentCommandEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_COMMANDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<PersistedRecent>;
    if (
      !parsed ||
      parsed.v !== RECENT_COMMANDS_VERSION ||
      !Array.isArray(parsed.items) ||
      typeof parsed.updatedAt !== "number"
    ) {
      localStorage.removeItem(RECENT_COMMANDS_KEY);
      return [];
    }
    if (now - parsed.updatedAt > RECENT_COMMANDS_TTL_MS) {
      localStorage.removeItem(RECENT_COMMANDS_KEY);
      return [];
    }
    return parsed.items.filter(isValidEntry).slice(0, MAX_RECENT);
  } catch {
    try {
      localStorage.removeItem(RECENT_COMMANDS_KEY);
    } catch {
      // ignore
    }
    return [];
  }
}

function write(items: RecentCommandEntry[]): void {
  try {
    const payload: PersistedRecent = {
      v: RECENT_COMMANDS_VERSION,
      items: items.slice(0, MAX_RECENT),
      updatedAt: Date.now(),
    };
    localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota / private mode
  }
}

/**
 * Reads recent destinations reactively and exposes `record` to push a new one.
 * Dedupes by href (most recent wins) and trims to MAX_RECENT.
 */
export function useRecentCommands() {
  const [items, setItems] = useState<RecentCommandEntry[]>([]);

  useEffect(() => {
    setItems(read());
  }, []);

  const record = useCallback((entry: Omit<RecentCommandEntry, "timestamp">) => {
    setItems((prev) => {
      const next = [
        { ...entry, timestamp: Date.now() },
        ...prev.filter((item) => item.href !== entry.href),
      ].slice(0, MAX_RECENT);
      write(next);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setItems([]);
    try {
      localStorage.removeItem(RECENT_COMMANDS_KEY);
    } catch {
      // ignore
    }
  }, []);

  return { items, record, clear };
}
