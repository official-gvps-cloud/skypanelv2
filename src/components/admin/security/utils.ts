import { normalizeOverride } from "@/components/admin/rate-limit-monitoring/normalize";
import type { AccountOverrideForm, AccountSearchResult } from "./types";

export function toDateTimeLocalInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  const hours = `${date.getHours()}`.padStart(2, "0");
  const minutes = `${date.getMinutes()}`.padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function emptyAccountForm(defaultLimit: number, defaultWindow: number): AccountOverrideForm {
  return {
    userId: "",
    email: "",
    maxRequests: defaultLimit,
    windowMinutes: defaultWindow,
    reason: "",
    expiresAt: "",
  };
}

export function normalizeAccount(account: AccountSearchResult): AccountSearchResult {
  return {
    ...account,
    activeOverride: account.activeOverride ? normalizeOverride(account.activeOverride) : null,
    recentIps: Array.isArray(account.recentIps) ? account.recentIps : [],
  };
}
