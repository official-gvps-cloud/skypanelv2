/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/AuthContext";
import {
  DEFAULT_DISPLAY_CURRENCIES,
  normalizeDisplayCurrency,
  readStoredDisplayCurrency,
  readUserDisplayCurrency,
  resolveDisplayCurrency,
  storedCurrencyToMigrate,
  writeStoredDisplayCurrency,
  type DisplayCurrencyCode,
  type DisplayCurrencyOption,
} from "@/lib/displayCurrency";

export const fxKeys = {
  all: ["pricing", "fx"] as const,
};

export interface FxRatesPayload {
  success: boolean;
  base: "USD";
  rates: Record<string, number>;
  updatedAt: string | null;
  currencies: DisplayCurrencyOption[];
  stale: boolean;
}

interface CurrencyContextValue {
  currency: DisplayCurrencyCode;
  setCurrency: (code: string) => void;
  rates: Record<string, number>;
  currencies: DisplayCurrencyOption[];
  rate: number;
  stale: boolean;
  updatedAt: string | null;
}

const CurrencyContext = createContext<CurrencyContextValue | undefined>(undefined);

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, updatePreferences } = useAuth();
  const updatePreferencesRef = useRef(updatePreferences);
  updatePreferencesRef.current = updatePreferences;
  const migratedForUserRef = useRef<string | null>(null);

  const [currency, setCurrencyState] = useState<DisplayCurrencyCode>(() =>
    readStoredDisplayCurrency(browserStorage()),
  );

  const fxQuery = useQuery({
    queryKey: fxKeys.all,
    queryFn: async () => {
      const data = await apiClient.get<FxRatesPayload>("/pricing/fx");
      if (!data?.rates || typeof data.rates !== "object") {
        throw new Error("Invalid FX payload");
      }
      return data;
    },
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });

  const currencies = useMemo<DisplayCurrencyOption[]>(() => {
    const base = fxQuery.data?.currencies?.length
      ? fxQuery.data.currencies
      : DEFAULT_DISPLAY_CURRENCIES;
    if (base.some((item) => item.code === currency)) return base;
    const extra = DEFAULT_DISPLAY_CURRENCIES.find((item) => item.code === currency);
    return extra ? [...base, extra] : base;
  }, [currency, fxQuery.data?.currencies]);

  const rates = useMemo<Record<string, number>>(
    () => ({ USD: 1, ...(fxQuery.data?.rates ?? {}) }),
    [fxQuery.data?.rates],
  );

  const serverCurrency = user ? readUserDisplayCurrency(user.preferences) : null;

  useEffect(() => {
    if (authLoading) return;

    const stored = readStoredDisplayCurrency(browserStorage());
    const next = resolveDisplayCurrency({
      authenticated: Boolean(user),
      preferences: user?.preferences,
      stored,
    });
    setCurrencyState(next);
    writeStoredDisplayCurrency(next, browserStorage());

    const migrate = storedCurrencyToMigrate({
      authenticated: Boolean(user),
      preferences: user?.preferences,
      stored,
    });
    if (!user || !migrate) return;

    const migrateKey = `${user.id}:${migrate}`;
    if (migratedForUserRef.current === migrateKey) return;
    migratedForUserRef.current = migrateKey;
    void updatePreferencesRef.current({ displayCurrency: migrate }).catch((error) => {
      migratedForUserRef.current = null;
      console.error("Failed to persist display currency:", error);
    });
  }, [authLoading, serverCurrency, user]);

  const setCurrency = useCallback(
    (code: string) => {
      const next = normalizeDisplayCurrency(code);
      setCurrencyState(next);
      writeStoredDisplayCurrency(next, browserStorage());
      if (!user) return;
      void updatePreferencesRef.current({ displayCurrency: next }).catch((error) => {
        console.error("Failed to persist display currency:", error);
        toast.errorDescribed(
          "Display currency was not saved to your account",
          error instanceof Error ? error.message : "Try again from Settings.",
        );
      });
    },
    [user],
  );

  const value = useMemo<CurrencyContextValue>(
    () => ({
      currency,
      setCurrency,
      rates,
      currencies,
      rate: currency === "USD" ? 1 : (rates[currency] ?? 0),
      stale: Boolean(fxQuery.data?.stale),
      updatedAt: fxQuery.data?.updatedAt ?? null,
    }),
    [currency, currencies, fxQuery.data?.stale, fxQuery.data?.updatedAt, rates, setCurrency],
  );

  return (
    <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextValue {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error("useCurrency must be used within a CurrencyProvider");
  }
  return context;
}
