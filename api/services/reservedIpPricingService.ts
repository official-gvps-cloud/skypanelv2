/**
 * Reserved IP Pricing Service
 *
 * Singleton `reserved_ip_pricing` row: base (upstream wholesale) + markup.
 * Customer monthly = base + markup; hourly = monthly / 730 (same as vps_plans / volumes).
 */

import { query } from "../lib/database.js";
import { getProviderTokenByType } from "../lib/providerTokens.js";
import { linodeService } from "./linodeService.js";

export interface ReservedIpPricingConfig {
  base_price_monthly: number;
  markup_price_monthly: number;
  is_active: boolean;
  notes: string | null;
  last_synced_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface ReservedIpPricingPatch {
  base_price_monthly?: number;
  markup_price_monthly?: number;
  is_active?: boolean;
  notes?: string | null;
}

const HOURS_PER_MONTH = 730;

export async function getReservedIpPricing(): Promise<ReservedIpPricingConfig> {
  const result = await query(
    `SELECT base_price_monthly, markup_price_monthly, is_active, notes,
            last_synced_at, created_at, updated_at
     FROM reserved_ip_pricing
     WHERE id = TRUE`,
  );
  if (!result.rows[0]) {
    throw new Error("Reserved IP pricing config row is missing");
  }
  return normalizeConfig(result.rows[0]);
}

export async function getReservedIpPricingSafe(): Promise<ReservedIpPricingConfig | null> {
  try {
    return await getReservedIpPricing();
  } catch {
    return null;
  }
}

export async function updateReservedIpPricing(
  patch: ReservedIpPricingPatch,
): Promise<ReservedIpPricingConfig> {
  const allowed: Array<keyof ReservedIpPricingPatch> = [
    "base_price_monthly",
    "markup_price_monthly",
    "is_active",
    "notes",
  ];

  const sets: string[] = [];
  const values: unknown[] = [];
  let idx = 1;
  for (const field of allowed) {
    if (patch[field] !== undefined) {
      sets.push(`${field} = $${idx}`);
      values.push(patch[field]);
      idx++;
    }
  }
  if (sets.length === 0) {
    return getReservedIpPricing();
  }

  const result = await query(
    `UPDATE reserved_ip_pricing
     SET ${sets.join(", ")}, updated_at = NOW()
     WHERE id = TRUE
     RETURNING base_price_monthly, markup_price_monthly, is_active, notes,
               last_synced_at, created_at, updated_at`,
    values,
  );
  if (!result.rows[0]) {
    throw new Error("Reserved IP pricing config row is missing");
  }
  const cfg = normalizeConfig(result.rows[0]);

  const priceChanged =
    patch.base_price_monthly !== undefined ||
    patch.markup_price_monthly !== undefined;
  if (priceChanged) {
    const hourly = customerHourlyRate(cfg);
    await query(
      `UPDATE reserved_ips
       SET hourly_price = $1, updated_at = NOW()
       WHERE status IN ('active', 'suspended')`,
      [hourly],
    );
  }

  return cfg;
}

/**
 * Pull upstream wholesale monthly base from GET /networking/reserved/ips/types.
 * Does not modify markup_price_monthly.
 */
export async function syncReservedIpBaseFromProvider(): Promise<ReservedIpPricingConfig> {
  const provider = await getProviderTokenByType("linode");
  const types = await linodeService.getReservedIPTypes(
    provider?.token || undefined,
  );
  const ipv4 =
    types.find((t) => t.id === "reserved-ipv4") ||
    types.find((t) => /ipv4/i.test(t.id) || /ipv4/i.test(t.label)) ||
    types[0];
  if (!ipv4?.price) {
    throw new Error("Upstream reserved IP pricing types returned no price data");
  }

  let monthly: number | null =
    ipv4.price.monthly != null && Number.isFinite(Number(ipv4.price.monthly))
      ? Number(ipv4.price.monthly)
      : null;
  if (monthly == null || monthly <= 0) {
    const hourly = Number(ipv4.price.hourly);
    if (!Number.isFinite(hourly) || hourly < 0) {
      throw new Error("Upstream reserved IP price missing monthly and hourly");
    }
    monthly = Number((hourly * HOURS_PER_MONTH).toFixed(4));
  } else {
    monthly = Number(monthly.toFixed(4));
  }

  const result = await query(
    `UPDATE reserved_ip_pricing
     SET base_price_monthly = $1,
         last_synced_at = NOW(),
         updated_at = NOW()
     WHERE id = TRUE
     RETURNING base_price_monthly, markup_price_monthly, is_active, notes,
               last_synced_at, created_at, updated_at`,
    [monthly],
  );
  if (!result.rows[0]) {
    throw new Error("Reserved IP pricing config row is missing");
  }
  const cfg = normalizeConfig(result.rows[0]);
  const hourly = customerHourlyRate(cfg);
  await query(
    `UPDATE reserved_ips
     SET hourly_price = $1, updated_at = NOW()
     WHERE status IN ('active', 'suspended')`,
    [hourly],
  );
  return cfg;
}

export function customerRates(cfg: ReservedIpPricingConfig): {
  monthly: number;
  hourly: number;
} {
  const monthly = cfg.base_price_monthly + cfg.markup_price_monthly;
  return {
    monthly: Number(monthly.toFixed(6)),
    hourly: Number((monthly / HOURS_PER_MONTH).toFixed(8)),
  };
}

export function customerHourlyRate(cfg: ReservedIpPricingConfig): number {
  return customerRates(cfg).hourly;
}

export function customerMonthlyRate(cfg: ReservedIpPricingConfig): number {
  return customerRates(cfg).monthly;
}

/**
 * One roster line for support chat. Reserved IPs are an hourly add-on, not a
 * VPS/hosting plan — the plan roster must name them so the model does not deny
 * or invent the product. Never hardcode a dollar amount in docs; this reads
 * the live catalog row.
 */
export function formatReservedIpRosterForPrompt(
  cfg: ReservedIpPricingConfig | null,
): string {
  if (!cfg) {
    return (
      'Reserved public IPv4 (hourly add-on, not a VPS plan): rate unavailable. ' +
      'Do not invent a reserved-IP price. Link to /reserved-ips and /docs/vps-guide/reserved-ips.'
    );
  }
  if (!cfg.is_active) {
    return (
      'Reserved public IPv4 (hourly add-on, not a VPS plan): sales currently disabled. ' +
      'Existing holds continue to bill. Manage at /reserved-ips. Do not invent a reserved-IP price.'
    );
  }
  const rates = customerRates(cfg);
  return (
    `Reserved public IPv4 (hourly add-on, not a VPS plan): $${rates.hourly.toFixed(6)}/hr ` +
    `(~$${rates.monthly.toFixed(2)}/mo) — manage at /reserved-ips`
  );
}

export async function getReservedIpRosterForPrompt(): Promise<string> {
  const cfg = await getReservedIpPricingSafe();
  return formatReservedIpRosterForPrompt(cfg);
}

function normalizeConfig(row: Record<string, unknown>): ReservedIpPricingConfig {
  return {
    base_price_monthly: parseFloat(String(row.base_price_monthly ?? "0")),
    markup_price_monthly: parseFloat(String(row.markup_price_monthly ?? "0")),
    is_active: Boolean(row.is_active),
    notes: (row.notes as string | null) ?? null,
    last_synced_at: row.last_synced_at
      ? new Date(row.last_synced_at as Date)
      : null,
    created_at: new Date(row.created_at as Date),
    updated_at: new Date(row.updated_at as Date),
  };
}
