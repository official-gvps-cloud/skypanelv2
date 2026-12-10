/**
 * Shared pricing formatters used by the marketing Pricing page,
 * HomeRedesign, and plan table components.
 *
 * Pure functions — no React dependencies.
 * Pass `currency` + `rate` to convert a USD catalog price for display.
 */

import { convertUsdAmount, getFractionDigits } from "@/lib/displayCurrency";

export interface PricingFormatOptions {
  currency?: string;
  rate?: number;
}

function formatMoney(
  amount: number | string | null | undefined,
  requestedDigits: number,
  { currency = "USD", rate }: PricingFormatOptions = {},
): string {
  const canConvert =
    currency.toUpperCase() !== "USD" &&
    Number.isFinite(rate) &&
    (rate as number) > 0;
  const displayCurrency = canConvert ? currency : "USD";
  const fallbackDigits = getFractionDigits(displayCurrency, requestedDigits);
  const zero = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: displayCurrency,
    ...fallbackDigits,
  }).format(0);

  if (amount == null) {
    return zero;
  }

  const value = typeof amount === "string" ? parseFloat(amount) : amount;

  if (!Number.isFinite(value) || value < 0) {
    return zero;
  }

  const converted = convertUsdAmount(value, displayCurrency, rate);
  const digits = getFractionDigits(displayCurrency, requestedDigits);

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: displayCurrency,
      ...digits,
    }).format(converted);
  } catch {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: requestedDigits,
      maximumFractionDigits: requestedDigits,
    }).format(value);
  }
}

/** Format a USD catalog amount (hourly rate display, 6 decimal places in USD). */
export const formatCurrency = (
  amount: number | string | null | undefined,
  options: PricingFormatOptions = {},
): string => formatMoney(amount, 6, options);

/** Format a USD catalog amount (monthly price display, 2 decimal places in USD). */
export const formatMonthly = (
  amount: number | string | null | undefined,
  options: PricingFormatOptions = {},
): string => formatMoney(amount, 2, options);

/** Format a resource count with a pluralised unit label. */
export const formatResource = (value: number, unit: string): string => {
  const pluralizeUnit = (u: string, count: number): string => {
    if (count === 1) return u;
    const specialCases: Record<string, string> = {
      "GB Memory": "GB Memory",
      "GB Storage": "GB Storage",
      Memory: "Memory",
      Storage: "Storage",
    };
    if (specialCases[u]) return specialCases[u];
    return `${u}s`;
  };
  return `${value} ${pluralizeUnit(unit, value)}`;
};

/** Convert Mbps to a human-readable "X Mbps" / "X Gbps" string. */
export const formatNetworkSpeed = (mbits: number): string => {
  if (mbits >= 1000) {
    const gbps = mbits / 1000;
    return `${Number.isInteger(gbps) ? gbps : gbps.toFixed(1)} Gbps`;
  }
  return `${mbits} Mbps`;
};
