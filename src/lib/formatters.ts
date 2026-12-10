/**
 * Shared formatting helpers for presentation logic.
 * Consolidating these utilities reduces duplicate code across pages
 * and ensures a consistent display for numerical values.
 */
import {
  convertUsdAmount,
  getFractionDigits,
  ZERO_DECIMAL_CURRENCIES,
} from "@/lib/displayCurrency";

export interface FormatCurrencyOptions {
  currency?: string;
  fallback?: string;
  absolute?: boolean;
  locale?: string;
  /** USD→display FX rate. Ignored when currency is USD or billedUsd is true. */
  rate?: number;
  /**
   * Format the amount as billed USD without conversion.
   * Use for wallets, invoices, and checkout.
   */
  billedUsd?: boolean;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

function resolveAmount(
  amount: number | null | undefined,
  absolute: boolean,
): number | null {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return null;
  }
  return absolute ? Math.abs(amount) : amount;
}

function formatWithIntl(
  value: number,
  {
    currency,
    locale,
    minimumFractionDigits,
    maximumFractionDigits,
  }: {
    currency: string;
    locale: string;
    minimumFractionDigits: number;
    maximumFractionDigits: number;
  },
): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits,
      maximumFractionDigits,
    }).format(value);
  } catch {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "USD",
      minimumFractionDigits,
      maximumFractionDigits,
    }).format(value);
  }
}

export function formatCurrency(
  amount: number | null | undefined,
  {
    currency = "USD",
    fallback,
    absolute = false,
    locale = "en-US",
    rate,
    billedUsd = false,
    minimumFractionDigits,
    maximumFractionDigits,
  }: FormatCurrencyOptions = {},
): string {
  const requestedDigits = minimumFractionDigits ?? 2;
  const canConvert =
    !billedUsd &&
    currency.toUpperCase() !== "USD" &&
    Number.isFinite(rate) &&
    (rate as number) > 0;
  const displayCurrency = canConvert ? currency : "USD";
  const digits = getFractionDigits(
    displayCurrency,
    maximumFractionDigits ?? requestedDigits,
  );
  const isZeroDecimal = ZERO_DECIMAL_CURRENCIES.has(
    displayCurrency.toUpperCase(),
  );
  const resolvedDigits = isZeroDecimal
    ? digits
    : {
        minimumFractionDigits:
          minimumFractionDigits ?? digits.minimumFractionDigits,
        maximumFractionDigits:
          maximumFractionDigits ?? digits.maximumFractionDigits,
      };

  const raw = resolveAmount(amount, absolute);
  if (raw === null) {
    const zero = formatWithIntl(0, {
      currency: displayCurrency,
      locale,
      ...resolvedDigits,
    });
    return fallback ?? zero;
  }

  const converted =
    billedUsd || displayCurrency.toUpperCase() === "USD"
      ? raw
      : convertUsdAmount(raw, displayCurrency, rate);

  return formatWithIntl(converted, {
    currency: displayCurrency,
    locale,
    ...resolvedDigits,
  });
}

export function formatBillingAmount(
  amount: number | null | undefined,
  {
    currency = "USD",
    fallback,
    absolute = false,
    locale = "en-US",
    rate,
    billedUsd = false,
    minimumFractionDigits,
    maximumFractionDigits,
  }: FormatCurrencyOptions = {},
): string {
  return formatCurrency(amount, {
    currency,
    fallback,
    absolute,
    locale,
    rate,
    billedUsd,
    minimumFractionDigits: minimumFractionDigits ?? 6,
    maximumFractionDigits: maximumFractionDigits ?? 6,
  });
}

export interface FormatBillingDateOptions {
  fallback?: string;
  locale?: string;
}

export function formatBillingDate(
  value: string | null | undefined,
  { fallback = "N/A", locale = "en-US" }: FormatBillingDateOptions = {},
): string {
  if (!value) return fallback;
  try {
    let date: Date;
    if (/^\d+$/.test(value)) {
      const ts = parseInt(value, 10);
      date = new Date(ts < 10_000_000_000 ? ts * 1000 : ts);
    } else {
      date = new Date(value);
    }
    if (isNaN(date.getTime())) return value;
    return date.toLocaleString(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return value;
  }
}

export interface FormatRemainingTimeOptions {
  fallback?: string;
}

/**
 * Format a remaining duration for live countdowns (e.g. PayRam payment
 * windows). Deliberately unit-tagged (`23h 08m 41s`) so it can never be
 * misread as a wall-clock time, unlike the absolute timestamp it replaced.
 */
export function formatRemainingTime(
  ms: number | null | undefined,
  { fallback = "Expiring…" }: FormatRemainingTimeOptions = {},
): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return fallback;
  }
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}h ${mm}m ${ss}s` : `${minutes}m ${ss}s`;
}

export interface FormatGigabytesOptions {
  precision?: number;
  fallback?: string;
}

export function formatGigabytes(
  megabytes: number | null | undefined,
  { precision = 0, fallback = "0 GB" }: FormatGigabytesOptions = {},
): string {
  if (!Number.isFinite(megabytes ?? NaN) || !megabytes) {
    return fallback;
  }

  const gigabytes = (megabytes as number) / 1024;
  const normalizedPrecision = Math.max(0, precision);

  if (normalizedPrecision === 0) {
    return `${Math.round(gigabytes)} GB`;
  }

  return `${gigabytes.toFixed(normalizedPrecision)} GB`;
}
