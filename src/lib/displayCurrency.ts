/**
 * Display-currency helpers for catalog/portal price conversion.
 * Ledger amounts stay USD; these codes are presentation only.
 */

export const DISPLAY_CURRENCY_CODES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "NZD",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "PLN",
  "CZK",
  "HUF",
  "RON",
  "JPY",
  "SGD",
  "HKD",
  "TWD",
  "MXN",
  "BRL",
  "PHP",
  "THB",
  "ILS",
] as const;

export type DisplayCurrencyCode = (typeof DISPLAY_CURRENCY_CODES)[number];

export const DISPLAY_CURRENCY_LABELS: Record<DisplayCurrencyCode, string> = {
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  CAD: "Canadian Dollar",
  AUD: "Australian Dollar",
  NZD: "New Zealand Dollar",
  CHF: "Swiss Franc",
  SEK: "Swedish Krona",
  NOK: "Norwegian Krone",
  DKK: "Danish Krone",
  PLN: "Polish Złoty",
  CZK: "Czech Koruna",
  HUF: "Hungarian Forint",
  RON: "Romanian Leu",
  JPY: "Japanese Yen",
  SGD: "Singapore Dollar",
  HKD: "Hong Kong Dollar",
  TWD: "New Taiwan Dollar",
  MXN: "Mexican Peso",
  BRL: "Brazilian Real",
  PHP: "Philippine Peso",
  THB: "Thai Baht",
  ILS: "Israeli New Shekel",
};

export const ZERO_DECIMAL_CURRENCIES = new Set<string>(["JPY", "HUF", "TWD"]);

const DISPLAY_CURRENCY_SET = new Set<string>(DISPLAY_CURRENCY_CODES);

export const DISPLAY_CURRENCY_STORAGE_KEY = "skypanelv2:display-currency";

export type DisplayCurrencyStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function isDisplayCurrency(code: unknown): code is DisplayCurrencyCode {
  return typeof code === "string" && DISPLAY_CURRENCY_SET.has(code.toUpperCase());
}

export function normalizeDisplayCurrency(code: unknown): DisplayCurrencyCode {
  if (typeof code !== "string") return "USD";
  const upper = code.toUpperCase();
  return DISPLAY_CURRENCY_SET.has(upper) ? (upper as DisplayCurrencyCode) : "USD";
}

function asPreferenceObject(value: unknown): Record<string, unknown> | null {
  let root: unknown = value;
  if (typeof root === "string") {
    try {
      root = JSON.parse(root);
    } catch {
      return null;
    }
  }
  if (!root || typeof root !== "object" || Array.isArray(root)) {
    return null;
  }
  return root as Record<string, unknown>;
}

/**
 * Read the account-level display currency from `users.preferences`.
 * Returns null when the user has not saved one yet.
 */
export function readUserDisplayCurrency(
  preferences: unknown,
): DisplayCurrencyCode | null {
  const root = asPreferenceObject(preferences);
  if (!root) return null;

  const nested = asPreferenceObject(root.notifications);
  const candidates = [
    root.displayCurrency,
    root.display_currency,
    nested?.displayCurrency,
    nested?.display_currency,
  ];

  for (const value of candidates) {
    if (isDisplayCurrency(value)) {
      return normalizeDisplayCurrency(value);
    }
  }
  return null;
}

export function readStoredDisplayCurrency(
  storage?: Pick<DisplayCurrencyStorage, "getItem"> | null,
): DisplayCurrencyCode {
  if (!storage) return "USD";
  try {
    return normalizeDisplayCurrency(storage.getItem(DISPLAY_CURRENCY_STORAGE_KEY));
  } catch {
    return "USD";
  }
}

export function writeStoredDisplayCurrency(
  code: DisplayCurrencyCode,
  storage?: Pick<DisplayCurrencyStorage, "setItem"> | null,
): void {
  if (!storage) return;
  try {
    storage.setItem(DISPLAY_CURRENCY_STORAGE_KEY, code);
  } catch {
    // ignore quota / private-mode failures
  }
}

/**
 * Resolve the active display currency.
 *
 * Logged-in users always win from `users.preferences.displayCurrency`.
 * localStorage is a cache for anonymous/public pages, and a one-time
 * fallback when an authenticated account has not saved a preference yet
 * (so this browser's CAD choice can be migrated up to the account).
 */
export function resolveDisplayCurrency(input: {
  authenticated: boolean;
  preferences?: unknown;
  stored?: unknown;
}): DisplayCurrencyCode {
  if (input.authenticated) {
    const fromUser = readUserDisplayCurrency(input.preferences);
    if (fromUser) return fromUser;
  }

  if (isDisplayCurrency(input.stored)) {
    return normalizeDisplayCurrency(input.stored);
  }

  return "USD";
}

/**
 * When a logged-in account has no saved currency but this browser already
 * cached a non-USD choice, persist that cache to the user record.
 */
export function storedCurrencyToMigrate(input: {
  authenticated: boolean;
  preferences?: unknown;
  stored?: unknown;
}): DisplayCurrencyCode | null {
  if (!input.authenticated) return null;
  if (readUserDisplayCurrency(input.preferences)) return null;
  if (!isDisplayCurrency(input.stored)) return null;
  const stored = normalizeDisplayCurrency(input.stored);
  return stored === "USD" ? null : stored;
}

export function convertUsdAmount(
  amountUsd: number,
  currency: string,
  rate: number | null | undefined,
): number {
  if (!Number.isFinite(amountUsd)) return 0;
  if (!currency || currency.toUpperCase() === "USD") return amountUsd;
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

export interface DisplayCurrencyOption {
  code: DisplayCurrencyCode;
  label: string;
}

export const DEFAULT_DISPLAY_CURRENCIES: DisplayCurrencyOption[] = DISPLAY_CURRENCY_CODES.map(
  (code) => ({ code, label: DISPLAY_CURRENCY_LABELS[code] }),
);
