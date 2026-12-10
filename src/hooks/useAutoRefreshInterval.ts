/**
 * Auto-refresh cadence vocabulary + persisted preference for admin surfaces
 * (support inbox queue, operations cockpit). Each surface passes its own
 * storage key so cadences are remembered independently.
 */

import { useState } from "react";

/** Predefined auto-refresh cadences shared by admin polling surfaces. */
export type AutoRefreshInterval = "off" | "15" | "30" | "60" | "120";

export const AUTO_REFRESH_OPTIONS: {
  value: AutoRefreshInterval;
  label: string;
}[] = [
  { value: "off", label: "Off" },
  { value: "15", label: "15 seconds" },
  { value: "30", label: "30 seconds" },
  { value: "60", label: "1 minute" },
  { value: "120", label: "2 minutes" },
];

export const DEFAULT_AUTO_REFRESH_INTERVAL: AutoRefreshInterval = "30";

export const AUTO_REFRESH_STORAGE_KEY =
  "skypanel.admin.support.autoRefreshInterval";

export const DASHBOARD_AUTO_REFRESH_STORAGE_KEY =
  "skypanel.admin.dashboard.autoRefreshInterval";

export const STAFF_SESSIONS_AUTO_REFRESH_STORAGE_KEY =
  "skypanel.admin.staffSessions.autoRefreshInterval";

/** Map a dropdown value to TanStack Query `refetchInterval` (ms or false). */
export function autoRefreshIntervalToMs(
  value: AutoRefreshInterval,
): number | false {
  if (value === "off") return false;
  return Number(value) * 1000;
}

export function parseAutoRefreshInterval(
  raw: string | null | undefined,
): AutoRefreshInterval {
  if (
    raw === "off" ||
    raw === "15" ||
    raw === "30" ||
    raw === "60" ||
    raw === "120"
  ) {
    return raw;
  }
  return DEFAULT_AUTO_REFRESH_INTERVAL;
}

/**
 * Persisted auto-refresh preference for one surface. The setter writes
 * through to localStorage; in-memory state still applies when persistence
 * fails (quota / private mode).
 */
export function useAutoRefreshInterval(storageKey: string) {
  const [autoRefreshInterval, setAutoRefreshInterval] =
    useState<AutoRefreshInterval>(() => {
      try {
        return parseAutoRefreshInterval(localStorage.getItem(storageKey));
      } catch {
        return DEFAULT_AUTO_REFRESH_INTERVAL;
      }
    });

  const updateAutoRefreshInterval = (value: AutoRefreshInterval) => {
    setAutoRefreshInterval(value);
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // Ignore quota / private-mode failures; in-memory state still applies.
    }
  };

  return {
    autoRefreshInterval,
    setAutoRefreshInterval: updateAutoRefreshInterval,
  };
}
