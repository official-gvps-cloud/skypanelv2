/**
 * Remaining-time helpers for the customer portal.
 *
 * SkyPanel does not sell a single “days remaining” cycle for every product:
 * VPS is hourly from the org wallet, hosting and App Platform are monthly
 * prepaid with a real next-billing / period-end timestamp.
 *
 * Never invent a billing cycle. If there is no ISO date and no hourly burn,
 * callers should render wallet/balance context instead of a fake countdown.
 */

/** Matches `BillingCronService` low-balance emails (`wallets.balance < 5`). */
export const LOW_WALLET_USD = 5;

export type RemainingTone = "ok" | "warning" | "critical";

const DAY_MS = 86_400_000;

export function msUntil(
  iso: string | null | undefined,
  now = Date.now(),
): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return t - now;
}

/** Whole days until `iso` (negative when overdue). Null when the date is missing. */
export function daysUntil(
  iso: string | null | undefined,
  now = Date.now(),
): number | null {
  const ms = msUntil(iso, now);
  if (ms == null) return null;
  return Math.ceil(ms / DAY_MS);
}

/** Estimated hours until the wallet is empty at the given hourly burn. */
export function hoursUntilEmpty(
  balance: number,
  hourlyBurn: number,
): number | null {
  if (!Number.isFinite(balance) || !Number.isFinite(hourlyBurn)) return null;
  if (hourlyBurn <= 0) return null;
  if (balance <= 0) return 0;
  return balance / hourlyBurn;
}

export function remainingToneFromDays(days: number | null): RemainingTone {
  if (days == null) return "ok";
  if (days <= 0) return "critical";
  if (days <= 3) return "warning";
  return "ok";
}

export function remainingToneFromHours(hours: number | null): RemainingTone {
  if (hours == null) return "ok";
  if (hours <= 0) return "critical";
  if (hours < 24) return "critical";
  if (hours < 72) return "warning";
  return "ok";
}

export function formatDaysRemaining(days: number | null): string | null {
  if (days == null) return null;
  if (days < 0) {
    const n = Math.abs(days);
    return n === 1 ? "Overdue by 1 day" : `Overdue by ${n} days`;
  }
  if (days === 0) return "Due today";
  if (days === 1) return "1 day left";
  return `${days} days left`;
}

export function formatHoursRemaining(hours: number | null): string | null {
  if (hours == null) return null;
  if (hours <= 0) return "Wallet empty";
  if (hours < 1) return "< 1 hour of runtime";
  if (hours < 24) {
    const h = Math.max(1, Math.floor(hours));
    return h === 1 ? "~1 hour of runtime" : `~${h} hours of runtime`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) return "~1 day of runtime";
  return `~${days} days of runtime`;
}

/** Short KPI label for stat cards (`14h`, `2d`). */
export function formatCompactHoursRemaining(hours: number | null): string | null {
  if (hours == null) return null;
  if (hours <= 0) return "Empty";
  if (hours < 1) return "<1h";
  if (hours < 24) return `~${Math.max(1, Math.floor(hours))}h`;
  return `~${Math.floor(hours / 24)}d`;
}

export function cycleIsOverdue(
  iso: string | null | undefined,
  now = Date.now(),
): boolean {
  const days = daysUntil(iso, now);
  return days != null && days <= 0;
}

export interface WalletRunway {
  hours: number | null;
  text: string;
  compact: string;
  tone: RemainingTone;
}

/**
 * Org-level VPS runway: hours-until-empty at current hourly burn.
 * When nothing is burning hourly, return wallet context — not a fake cycle.
 */
export function walletRunway(
  balance: number,
  hourlyBurn: number,
): WalletRunway {
  const hours = hoursUntilEmpty(balance, hourlyBurn);
  if (hours == null) {
    if (balance <= 0) {
      return {
        hours: null,
        text: "Wallet empty",
        compact: "Empty",
        tone: "critical",
      };
    }
    return {
      hours: null,
      text: "Wallet billed hourly",
      compact: "Hourly",
      tone: balance < LOW_WALLET_USD ? "warning" : "ok",
    };
  }
  const text = formatHoursRemaining(hours);
  return {
    hours,
    text: text ?? "Wallet billed hourly",
    compact: formatCompactHoursRemaining(hours) ?? "Hourly",
    tone: remainingToneFromHours(hours),
  };
}

export function soonestIso(
  values: Array<string | null | undefined>,
): string | null {
  let soonest: string | null = null;
  let soonestMs = Infinity;
  for (const value of values) {
    if (!value) continue;
    const t = new Date(value).getTime();
    if (Number.isNaN(t)) continue;
    if (t < soonestMs) {
      soonestMs = t;
      soonest = value;
    }
  }
  return soonest;
}
