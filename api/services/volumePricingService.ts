/**
 * Volume Pricing Service
 *
 * Reads / mutates the single-row global volume pricing config (table `volume_pricing`)
 * and computes per-volume hourly rates using the same `/730` convention as vps_plans.
 *
 * Pricing model (per-GB/month):
 *   customer rate = base_price_per_gb_month + markup_price_per_gb_month
 *   volume monthly cost = customer rate × size_gb
 *   volume hourly  cost = customer rate × size_gb / 730   <-- hours in a 30-day month
 *
 * This mirrors how BillingService derives VPS hourly rates from
 * `vps_plans.base_price + markup_price` (divided by 730).
 */

import { query } from "../lib/database.js";

export interface VolumePricingConfig {
  base_price_per_gb_month: number;
  markup_price_per_gb_month: number;
  min_size_gb: number;
  max_size_gb: number;
  max_volumes_per_provider: number;
  is_active: boolean;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Allowed patch fields for the global config.
 */
export interface VolumePricingPatch {
  base_price_per_gb_month?: number;
  markup_price_per_gb_month?: number;
  min_size_gb?: number;
  max_size_gb?: number;
  max_volumes_per_provider?: number;
  is_active?: boolean;
  notes?: string | null;
}

const HOURS_PER_MONTH = 730; // matching vps_plans convention

/**
 * Return the single volume pricing row. Throws if the config row is missing
 * (a fresh database always seeds it via migration 078).
 *
 * Reads both `max_volumes_per_provider` (canonical) and `max_volumes_per_linode`
 * (legacy, kept in sync) so a rollback to before migration 079 doesn't lose data.
 */
export async function getVolumePricing(): Promise<VolumePricingConfig> {
  const result = await query(
    `SELECT base_price_per_gb_month,
            markup_price_per_gb_month,
            min_size_gb,
            max_size_gb,
            max_volumes_per_provider,
            max_volumes_per_linode,
            is_active,
            notes,
            created_at,
            updated_at
     FROM volume_pricing
     WHERE id = TRUE`,
  );
  if (!result.rows[0]) {
    throw new Error("Volume pricing config row is missing");
  }
  return normalizeConfig(result.rows[0]);
}

/**
 * Like getVolumePricing() but returns null instead of throwing when the
 * singleton row is missing. Use ONLY on read paths where a missing config
 * should surface as a clean "disabled" empty state rather than a 500.
 *
 * Do NOT use on write paths or validators — those should keep the throw
 * so they fail loudly if the admin hasn't seeded pricing.
 */
export async function getVolumePricingSafe(): Promise<VolumePricingConfig | null> {
  const result = await query(
    `SELECT base_price_per_gb_month,
            markup_price_per_gb_month,
            min_size_gb,
            max_size_gb,
            max_volumes_per_provider,
            max_volumes_per_linode,
            is_active,
            notes,
            created_at,
            updated_at
     FROM volume_pricing
     WHERE id = TRUE`,
  );
  return result.rows[0] ? normalizeConfig(result.rows[0]) : null;
}

/**
 * Atomically update the single config row. Returns the new config.
 *
 * Writes `max_volumes_per_provider` and mirrors the value to the legacy
 * `max_volumes_per_linode` column for the one-release transition window.
 *
 * If `base_price_per_gb_month` or `markup_price_per_gb_month` change, also
 * recomputes the denormalized `volumes.hourly_price` for every non-deleted
 * row so any reader of that column (admin overview, customer preview)
 * reflects the new rate immediately. The billing service always recomputes
 * authoritatively from `volume_pricing` at bill time, so this is purely a
 * freshness fix for downstream consumers.
 */
export async function updateVolumePricing(
  patch: VolumePricingPatch,
): Promise<VolumePricingConfig> {
  const allowed: Array<keyof VolumePricingPatch> = [
    "base_price_per_gb_month",
    "markup_price_per_gb_month",
    "min_size_gb",
    "max_size_gb",
    "max_volumes_per_provider",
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
      // Mirror the new column to the legacy one so a rollback keeps working.
      if (field === "max_volumes_per_provider") {
        sets.push(`max_volumes_per_linode = $${idx}`);
        values.push(patch[field]);
        idx++;
      }
    }
  }
  if (sets.length === 0) {
    return getVolumePricing();
  }

  const result = await query(
    `UPDATE volume_pricing
     SET ${sets.join(", ")}, updated_at = NOW()
     WHERE id = TRUE
     RETURNING base_price_per_gb_month,
               markup_price_per_gb_month,
               min_size_gb,
               max_size_gb,
               max_volumes_per_provider,
               max_volumes_per_linode,
               is_active,
               notes,
               created_at,
               updated_at`,
    values,
  );
  if (!result.rows[0]) {
    throw new Error("Volume pricing config row is missing");
  }
  const cfg = normalizeConfig(result.rows[0]);

  const priceChanged =
    patch.base_price_per_gb_month !== undefined ||
    patch.markup_price_per_gb_month !== undefined;
  if (priceChanged) {
    const perGbHour = perGbHourlyRate(cfg);
    // Round to 8dp to match the precision used in volumeHelpers.createAttachedVolume
    // and resizeVolumeGrow, so a recomputed value is byte-identical to a fresh
    // create.
    await query(
      `UPDATE volumes
       SET hourly_price = ROUND(($1::numeric * size_gb)::numeric, 8),
           updated_at = NOW()
       WHERE status <> 'deleted'`,
      [perGbHour],
    );
  }

  return cfg;
}

/**
 * Per-GB hourly rate (= customer rate / 730).
 */
export function perGbHourlyRate(cfg: VolumePricingConfig): number {
  const rates = customerRates(cfg);
  return Number((rates.per_gb_month / HOURS_PER_MONTH).toFixed(8));
}

/**
 * Per-GB monthly rate the customer pays (= base + markup).
 */
export function customerRates(cfg: VolumePricingConfig): {
  per_gb_month: number;
  per_gb_hour: number;
} {
  const perGbMonth =
    cfg.base_price_per_gb_month + cfg.markup_price_per_gb_month;
  return {
    per_gb_month: Number(perGbMonth.toFixed(6)),
    per_gb_hour: Number((perGbMonth / HOURS_PER_MONTH).toFixed(8)),
  };
}

/**
 * Hourly cost for a specific volume size.
 */
export function volumeHourlyCost(
  sizeGb: number,
  cfg: VolumePricingConfig,
): number {
  return Number((perGbHourlyRate(cfg) * sizeGb).toFixed(8));
}

/**
 * Monthly cost for a specific volume size (30-day month).
 */
export function volumeMonthlyCost(
  sizeGb: number,
  cfg: VolumePricingConfig,
): number {
  const rates = customerRates(cfg);
  return Number((rates.per_gb_month * sizeGb).toFixed(6));
}

function normalizeConfig(row: Record<string, unknown>): VolumePricingConfig {
  // Prefer the new column, fall back to the legacy one if the new one isn't
  // populated yet (e.g. a fresh row created before migration 079 backfilled).
  const maxVolumes =
    row.max_volumes_per_provider != null
      ? Number(row.max_volumes_per_provider)
      : Number(row.max_volumes_per_linode ?? 8);
  return {
    base_price_per_gb_month: parseFloat(
      String(row.base_price_per_gb_month ?? "0"),
    ),
    markup_price_per_gb_month: parseFloat(
      String(row.markup_price_per_gb_month ?? "0"),
    ),
    min_size_gb: Number(row.min_size_gb ?? 10),
    max_size_gb: Number(row.max_size_gb ?? 10240),
    max_volumes_per_provider: maxVolumes,
    is_active: Boolean(row.is_active),
    notes: (row.notes as string | null) ?? null,
    created_at: new Date(row.created_at as Date),
    updated_at: new Date(row.updated_at as Date),
  };
}
