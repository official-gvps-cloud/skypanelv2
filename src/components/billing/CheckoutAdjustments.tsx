import { useEffect, useMemo, useRef, useState } from "react";
import { TicketPercent } from "lucide-react";

import { apiClient } from "@/lib/api";
import { mergeTaxCountries } from "@/lib/taxCountries";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type CheckoutKind = "wallet" | "vps" | "hosting" | "platform";

export interface OrderPriceBreakdown {
  subtotal: number;
  orgDiscountPercent: number;
  orgDiscountAmount: number;
  couponCode: string | null;
  couponId: string | null;
  couponDiscountAmount: number;
  discountedSubtotal: number;
  taxableAmount: number;
  taxRuleId: string | null;
  taxCountry: string | null;
  taxRegion: string | null;
  taxRatePercent: number;
  taxAmount: number;
  total: number;
}

export interface CheckoutAdjustmentsValue {
  couponCode: string;
  taxCountry: string;
  taxRegion: string;
}

export const EMPTY_CHECKOUT_ADJUSTMENTS: CheckoutAdjustmentsValue = {
  couponCode: "",
  taxCountry: "none",
  taxRegion: "",
};

const NONE_COUNTRY = { value: "none", label: "No country / default rule" };

export function CheckoutAdjustments({
  subtotal,
  kind,
  value,
  onChange,
  onBreakdown,
  className,
}: {
  subtotal: number;
  kind: CheckoutKind;
  value: CheckoutAdjustmentsValue;
  onChange: (next: CheckoutAdjustmentsValue) => void;
  onBreakdown?: (breakdown: OrderPriceBreakdown | null) => void;
  className?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<OrderPriceBreakdown | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [couponsEnabled, setCouponsEnabled] = useState(true);
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [extraTaxCountries, setExtraTaxCountries] = useState<string[]>([]);

  const taxCountryItems = useMemo(
    () => [NONE_COUNTRY, ...mergeTaxCountries(extraTaxCountries)],
    [extraTaxCountries],
  );
  const onBreakdownRef = useRef(onBreakdown);
  onBreakdownRef.current = onBreakdown;

  useEffect(() => {
    let cancelled = false;
    void apiClient
      .get<{ couponsEnabled?: boolean; taxEnabled?: boolean; taxCountries?: string[] }>(
        "/payments/checkout-options",
      )
      .then((data) => {
        if (cancelled) return;
        setCouponsEnabled(data.couponsEnabled !== false);
        setTaxEnabled(data.taxEnabled !== false);
        setExtraTaxCountries(Array.isArray(data.taxCountries) ? data.taxCountries : []);
      })
      .catch(() => {
        if (cancelled) return;
        setCouponsEnabled(true);
        setTaxEnabled(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!(subtotal > 0)) {
        setBreakdown(null);
        onBreakdownRef.current?.(null);
        return;
      }
      setQuoting(true);
      try {
        const data = await apiClient.post<{ breakdown: OrderPriceBreakdown }>(
          "/payments/quote",
          {
            subtotal,
            kind,
            couponCode: value.couponCode.trim() || undefined,
            taxCountry:
              value.taxCountry && value.taxCountry !== "none"
                ? value.taxCountry
                : undefined,
            taxRegion: value.taxRegion.trim() || undefined,
          },
        );
        if (cancelled) return;
        setError(null);
        setBreakdown(data.breakdown);
        onBreakdownRef.current?.(data.breakdown);
      } catch (err: any) {
        if (cancelled) return;
        setBreakdown(null);
        onBreakdownRef.current?.(null);
        setError(err?.message || "Could not apply coupon or tax");
      } finally {
        if (!cancelled) setQuoting(false);
      }
    };
    const timer = window.setTimeout(run, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [subtotal, kind, value.couponCode, value.taxCountry, value.taxRegion]);

  return (
    <div className={cn("space-y-3 rounded-lg border border-border p-3", className)}>
      <div className="flex items-center gap-2 text-sm font-medium">
        <TicketPercent className="size-4 text-primary" />
        Coupon and tax
      </div>
      {couponsEnabled || taxEnabled ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {couponsEnabled ? (
            <div className="space-y-1.5">
              <Label htmlFor={`coupon-${kind}`}>Coupon code</Label>
              <Input
                id={`coupon-${kind}`}
                value={value.couponCode}
                onChange={(e) => onChange({ ...value, couponCode: e.target.value.toUpperCase() })}
                placeholder="SAVE10"
                autoComplete="off"
              />
            </div>
          ) : null}
          {taxEnabled ? (
            <div className="space-y-1.5">
              <Label htmlFor={`tax-country-${kind}`}>Tax country</Label>
              <Select
                value={value.taxCountry || "none"}
                onValueChange={(next) => onChange({ ...value, taxCountry: next })}
              >
                <SelectTrigger id={`tax-country-${kind}`} className="w-full">
                  <SelectValue placeholder="Select country" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {taxCountryItems.map((country) => (
                    <SelectItem key={country.value} value={country.value}>
                      {country.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No coupon or tax adjustments on this checkout.</p>
      )}
      {taxEnabled ? (
        <div className="space-y-1.5">
          <Label htmlFor={`tax-region-${kind}`}>Region / state (optional)</Label>
          <Input
            id={`tax-region-${kind}`}
            value={value.taxRegion}
            onChange={(e) => onChange({ ...value, taxRegion: e.target.value })}
            placeholder="CA"
          />
        </div>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {quoting ? (
        <p className="text-xs text-muted-foreground">Updating total…</p>
      ) : breakdown ? (
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd>${breakdown.subtotal.toFixed(2)}</dd>
          </div>
          {breakdown.orgDiscountAmount > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                Org discount ({breakdown.orgDiscountPercent}%)
              </dt>
              <dd>−${breakdown.orgDiscountAmount.toFixed(2)}</dd>
            </div>
          ) : null}
          {breakdown.couponDiscountAmount > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                Coupon {breakdown.couponCode}
              </dt>
              <dd>−${breakdown.couponDiscountAmount.toFixed(2)}</dd>
            </div>
          ) : null}
          {breakdown.taxAmount > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                Tax ({breakdown.taxRatePercent}%)
              </dt>
              <dd>${breakdown.taxAmount.toFixed(2)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-border pt-1 font-medium">
            <dt>Due now</dt>
            <dd>${breakdown.total.toFixed(6)}</dd>
          </div>
        </dl>
      ) : null}
    </div>
  );
}

export function checkoutPayload(value: CheckoutAdjustmentsValue) {
  return {
    couponCode: value.couponCode.trim() || undefined,
    taxCountry:
      value.taxCountry && value.taxCountry !== "none" ? value.taxCountry : undefined,
    taxRegion: value.taxRegion.trim() || undefined,
  };
}
