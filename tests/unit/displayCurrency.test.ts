import { describe, expect, it } from 'vitest';

import {
  DISPLAY_CURRENCY_STORAGE_KEY,
  readStoredDisplayCurrency,
  readUserDisplayCurrency,
  resolveDisplayCurrency,
  storedCurrencyToMigrate,
  writeStoredDisplayCurrency,
} from '@/lib/displayCurrency';

function memoryStorage(initial?: string | null) {
  const store = new Map<string, string>();
  if (typeof initial === 'string') {
    store.set(DISPLAY_CURRENCY_STORAGE_KEY, initial);
  }
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    store,
  };
}

describe('readUserDisplayCurrency', () => {
  it('reads camelCase preferences.displayCurrency', () => {
    expect(readUserDisplayCurrency({ displayCurrency: 'CAD' })).toBe('CAD');
  });

  it('normalizes lowercase codes', () => {
    expect(readUserDisplayCurrency({ displayCurrency: 'cad' })).toBe('CAD');
  });

  it('returns null when the account has no saved currency', () => {
    expect(readUserDisplayCurrency({})).toBeNull();
    expect(readUserDisplayCurrency({ notifications: { emailNotifications: true } })).toBeNull();
    expect(readUserDisplayCurrency(null)).toBeNull();
  });

  it('parses a JSON string preferences blob', () => {
    expect(readUserDisplayCurrency(JSON.stringify({ displayCurrency: 'EUR' }))).toBe('EUR');
  });
});

describe('resolveDisplayCurrency — hydrate-from-user vs localStorage', () => {
  it('lets the authenticated user preference win over localStorage USD', () => {
    expect(
      resolveDisplayCurrency({
        authenticated: true,
        preferences: { displayCurrency: 'CAD' },
        stored: 'USD',
      }),
    ).toBe('CAD');
  });

  it('lets the authenticated user preference win over a different stored code', () => {
    expect(
      resolveDisplayCurrency({
        authenticated: true,
        preferences: { displayCurrency: 'CAD' },
        stored: 'EUR',
      }),
    ).toBe('CAD');
  });

  it('falls back to localStorage when the logged-in account has not saved one yet', () => {
    expect(
      resolveDisplayCurrency({
        authenticated: true,
        preferences: { notifications: { emailNotifications: true } },
        stored: 'CAD',
      }),
    ).toBe('CAD');
  });

  it('defaults a new-device login to USD when the account has no preference and storage is empty', () => {
    expect(
      resolveDisplayCurrency({
        authenticated: true,
        preferences: {},
        stored: null,
      }),
    ).toBe('USD');
  });

  it('uses localStorage for anonymous/public pages', () => {
    expect(
      resolveDisplayCurrency({
        authenticated: false,
        preferences: { displayCurrency: 'CAD' },
        stored: 'EUR',
      }),
    ).toBe('EUR');
  });

  it('defaults anonymous visitors without storage to USD', () => {
    expect(
      resolveDisplayCurrency({
        authenticated: false,
        stored: null,
      }),
    ).toBe('USD');
  });
});

describe('storedCurrencyToMigrate', () => {
  it('uploads a browser CAD cache when the account has no preference', () => {
    expect(
      storedCurrencyToMigrate({
        authenticated: true,
        preferences: {},
        stored: 'CAD',
      }),
    ).toBe('CAD');
  });

  it('does not migrate when the account already has a currency', () => {
    expect(
      storedCurrencyToMigrate({
        authenticated: true,
        preferences: { displayCurrency: 'CAD' },
        stored: 'EUR',
      }),
    ).toBeNull();
  });

  it('does not migrate anonymous localStorage or USD', () => {
    expect(
      storedCurrencyToMigrate({
        authenticated: false,
        stored: 'CAD',
      }),
    ).toBeNull();
    expect(
      storedCurrencyToMigrate({
        authenticated: true,
        preferences: {},
        stored: 'USD',
      }),
    ).toBeNull();
  });
});

describe('localStorage cache helpers', () => {
  it('reads and writes the display-currency key', () => {
    const storage = memoryStorage();
    writeStoredDisplayCurrency('CAD', storage);
    expect(storage.store.get(DISPLAY_CURRENCY_STORAGE_KEY)).toBe('CAD');
    expect(readStoredDisplayCurrency(storage)).toBe('CAD');
  });

  it('treats missing storage as USD', () => {
    expect(readStoredDisplayCurrency(null)).toBe('USD');
    expect(readStoredDisplayCurrency(memoryStorage())).toBe('USD');
  });
});
