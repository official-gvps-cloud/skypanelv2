import { useCallback } from "react";
import { useCurrency } from "@/contexts/CurrencyContext";
import {
  formatBillingAmount,
  formatCurrency,
  type FormatCurrencyOptions,
} from "@/lib/formatters";
import { formatCurrency as formatHourlyCatalog, formatMonthly } from "@/lib/pricingFormat";

type MoneyOptions = Omit<FormatCurrencyOptions, "currency" | "rate" | "billedUsd">;

/**
 * Bound money formatters for the current display currency.
 * Catalog helpers convert USD prices. Ledger helpers always show billed USD
 * and append an estimate when a display currency is selected.
 */
export function useMoneyFormat() {
  const { currency, rate, rates } = useCurrency();
  const canConvert = currency !== "USD" && Number.isFinite(rate) && rate > 0;

  const formatPrice = useCallback(
    (amount: number | null | undefined, options: MoneyOptions = {}) =>
      formatCurrency(amount, {
        ...options,
        currency,
        rate,
      }),
    [currency, rate],
  );

  const formatPriceHourly = useCallback(
    (amount: number | null | undefined, options: MoneyOptions = {}) =>
      formatBillingAmount(amount, {
        ...options,
        currency,
        rate,
      }),
    [currency, rate],
  );

  const formatCatalogMonthly = useCallback(
    (amount: number | string | null | undefined) =>
      formatMonthly(amount, { currency, rate }),
    [currency, rate],
  );

  const formatCatalogHourly = useCallback(
    (amount: number | string | null | undefined) =>
      formatHourlyCatalog(amount, { currency, rate }),
    [currency, rate],
  );

  const formatLedger = useCallback(
    (amount: number | null | undefined, options: MoneyOptions = {}) => {
      const usd = formatCurrency(amount, {
        ...options,
        billedUsd: true,
        currency: "USD",
      });
      if (!canConvert) return usd;
      const converted = formatCurrency(amount, {
        ...options,
        currency,
        rate,
      });
      return `${usd} ≈ ${converted}`;
    },
    [canConvert, currency, rate],
  );

  const formatLedgerHourly = useCallback(
    (amount: number | null | undefined, options: MoneyOptions = {}) => {
      const usd = formatBillingAmount(amount, {
        ...options,
        billedUsd: true,
        currency: "USD",
      });
      if (!canConvert) return usd;
      const converted = formatBillingAmount(amount, {
        ...options,
        currency,
        rate,
      });
      return `${usd} ≈ ${converted}`;
    },
    [canConvert, currency, rate],
  );

  /** KPI display: 2 decimals at $1+, 6 decimals for micro balances. */
  const formatLedgerAdaptive = useCallback(
    (amount: number | null | undefined) => {
      const n = amount ?? 0;
      if (Math.abs(n) >= 1) {
        return formatLedgerHourly(n, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
      }
      return formatLedgerHourly(n);
    },
    [formatLedgerHourly],
  );

  return {
    currency,
    rate,
    rates,
    canConvert,
    formatPrice,
    formatPriceHourly,
    formatCatalogMonthly,
    formatCatalogHourly,
    formatLedger,
    formatLedgerHourly,
    formatLedgerAdaptive,
  };
}
