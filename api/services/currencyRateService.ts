/**
 * Display-only FX rates for catalog/portal pricing.
 *
 * The ledger, wallets, invoices, and PayRam top-ups stay USD. These rates are
 * for converting USD catalog prices in the UI. Source is ECB daily rates via
 * Frankfurter (no API key). Fail closed to USD-only when the fetch fails.
 */

export const DISPLAY_CURRENCY_CODES = [
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'NZD',
  'CHF',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'RON',
  'JPY',
  'SGD',
  'HKD',
  'TWD',
  'MXN',
  'BRL',
  'PHP',
  'THB',
  'ILS',
] as const;

export type DisplayCurrencyCode = (typeof DISPLAY_CURRENCY_CODES)[number];

export const DISPLAY_CURRENCY_LABELS: Record<DisplayCurrencyCode, string> = {
  USD: 'US Dollar',
  EUR: 'Euro',
  GBP: 'British Pound',
  CAD: 'Canadian Dollar',
  AUD: 'Australian Dollar',
  NZD: 'New Zealand Dollar',
  CHF: 'Swiss Franc',
  SEK: 'Swedish Krona',
  NOK: 'Norwegian Krone',
  DKK: 'Danish Krone',
  PLN: 'Polish Złoty',
  CZK: 'Czech Koruna',
  HUF: 'Hungarian Forint',
  RON: 'Romanian Leu',
  JPY: 'Japanese Yen',
  SGD: 'Singapore Dollar',
  HKD: 'Hong Kong Dollar',
  TWD: 'New Taiwan Dollar',
  MXN: 'Mexican Peso',
  BRL: 'Brazilian Real',
  PHP: 'Philippine Peso',
  THB: 'Thai Baht',
  ILS: 'Israeli New Shekel',
};

export const ZERO_DECIMAL_CURRENCIES = new Set<string>(['JPY', 'HUF', 'TWD']);

const FRANKFURTER_URL = 'https://api.frankfurter.app/latest?from=USD';
const FETCH_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 60 * 60 * 1000;

export interface DisplayCurrencyOption {
  code: DisplayCurrencyCode;
  label: string;
}

export interface FxSnapshot {
  base: 'USD';
  rates: Record<string, number>;
  updatedAt: string | null;
  currencies: DisplayCurrencyOption[];
  stale: boolean;
}

interface CachedFx {
  snapshot: FxSnapshot;
  fetchedAt: number;
}

const DISPLAY_CURRENCY_SET = new Set<string>(DISPLAY_CURRENCY_CODES);

let cache: CachedFx | null = null;
let inFlight: Promise<FxSnapshot> | null = null;

export function isDisplayCurrency(code: unknown): code is DisplayCurrencyCode {
  return typeof code === 'string' && DISPLAY_CURRENCY_SET.has(code.toUpperCase());
}

export function normalizeDisplayCurrency(code: unknown): DisplayCurrencyCode {
  if (typeof code !== 'string') return 'USD';
  const upper = code.toUpperCase();
  return DISPLAY_CURRENCY_SET.has(upper) ? (upper as DisplayCurrencyCode) : 'USD';
}

/**
 * Convert a USD amount into `currency` using a USD→quote rate.
 * Missing/invalid rates return the original USD amount (fail closed).
 */
export function convertUsdAmount(
  amountUsd: number,
  currency: string,
  rate: number | null | undefined,
): number {
  if (!Number.isFinite(amountUsd)) return 0;
  if (!currency || currency.toUpperCase() === 'USD') return amountUsd;
  if (!Number.isFinite(rate) || (rate as number) <= 0) return amountUsd;
  return amountUsd * (rate as number);
}

export function getFractionDigits(
  currency: string,
  requested: number,
): { minimumFractionDigits: number; maximumFractionDigits: number } {
  if (ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())) {
    if (requested <= 2) {
      return { minimumFractionDigits: 0, maximumFractionDigits: 0 };
    }
    return { minimumFractionDigits: 0, maximumFractionDigits: 2 };
  }
  const digits = Math.max(0, requested);
  return { minimumFractionDigits: digits, maximumFractionDigits: digits };
}

function usdOnlySnapshot(stale: boolean): FxSnapshot {
  return {
    base: 'USD',
    rates: { USD: 1 },
    updatedAt: null,
    currencies: [{ code: 'USD', label: DISPLAY_CURRENCY_LABELS.USD }],
    stale,
  };
}

function buildSnapshot(
  rawRates: Record<string, unknown>,
  date: string | null,
): FxSnapshot {
  const rates: Record<string, number> = { USD: 1 };
  for (const code of DISPLAY_CURRENCY_CODES) {
    if (code === 'USD') continue;
    const value = rawRates[code];
    const parsed = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      rates[code] = parsed;
    }
  }

  const currencies: DisplayCurrencyOption[] = DISPLAY_CURRENCY_CODES.filter(
    (code) => code === 'USD' || Number.isFinite(rates[code]),
  ).map((code) => ({ code, label: DISPLAY_CURRENCY_LABELS[code] }));

  return {
    base: 'USD',
    rates,
    updatedAt: date,
    currencies,
    stale: false,
  };
}

export function resetCurrencyRateCache(): void {
  cache = null;
  inFlight = null;
}

function isCacheValid(): boolean {
  if (!cache) return false;
  return Date.now() - cache.fetchedAt < CACHE_TTL_MS;
}

async function fetchFrankfurterRates(): Promise<FxSnapshot> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(FRANKFURTER_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Frankfurter HTTP ${response.status}`);
    }
    const body = (await response.json()) as {
      rates?: Record<string, unknown>;
      date?: string;
    };
    if (!body?.rates || typeof body.rates !== 'object') {
      throw new Error('Frankfurter response missing rates');
    }
    return buildSnapshot(body.rates, typeof body.date === 'string' ? body.date : null);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cached USD→display FX snapshot. Never throws — returns USD-only on failure.
 */
export async function getFxSnapshot(): Promise<FxSnapshot> {
  if (isCacheValid() && cache) {
    return cache.snapshot;
  }

  if (inFlight) {
    return inFlight;
  }

  inFlight = (async () => {
    try {
      const snapshot = await fetchFrankfurterRates();
      cache = { snapshot, fetchedAt: Date.now() };
      return snapshot;
    } catch (error) {
      console.warn('Display FX fetch failed; serving USD-only rates:', error);
      if (cache?.snapshot) {
        return { ...cache.snapshot, stale: true };
      }
      return usdOnlySnapshot(true);
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}
