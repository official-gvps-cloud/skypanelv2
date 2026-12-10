/**
 * Pure App Platform billing math shared by purchase, renewal, prorated add-on
 * charges (backup enable, plan upgrade delta), and the frontend-facing plan
 * payloads. No DB access — keep it that way so tests stay trivial.
 */

export function roundCurrencyCents(value: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100) / 100;
}

/**
 * Price of the backups add-on for a platform plan: the linked `vps_plans`
 * backup columns when the plan carries them, otherwise 40% of the plan price
 * (Linode's own backups pricing, and the convention the /vps UI already
 * displays).
 */
export function computePlatformBackupPriceMonthly(row: {
  price_monthly: unknown;
  vps_backup_price_monthly?: unknown;
  vps_backup_upcharge_monthly?: unknown;
}): number {
  const linked =
    Number(row.vps_backup_price_monthly ?? 0) + Number(row.vps_backup_upcharge_monthly ?? 0);
  if (Number.isFinite(linked) && linked > 0) return roundCurrencyCents(linked);
  return roundCurrencyCents(Number(row.price_monthly ?? 0) * 0.4);
}

/**
 * Mid-period proration of a monthly price: the share of the current billing
 * period that has not elapsed yet. Clamped to [0, monthlyPrice] — an expired
 * period yields 0 (the renewal charges the full month), a degenerate period
 * falls back to the full price so an add-on is never silently free.
 */
export function prorateMonthlyAmount(opts: {
  monthlyPrice: number;
  periodStart: Date | string;
  periodEnd: Date | string;
  now?: Date;
}): number {
  const monthly = Number(opts.monthlyPrice);
  if (!Number.isFinite(monthly) || monthly <= 0) return 0;

  const start = new Date(opts.periodStart).getTime();
  const end = new Date(opts.periodEnd).getTime();
  const now = (opts.now ? new Date(opts.now) : new Date()).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return roundCurrencyCents(monthly);

  const total = end - start;
  if (total <= 0) return roundCurrencyCents(monthly);

  const remaining = end - Math.min(Math.max(now, start), end);
  if (remaining <= 0) return 0;

  return roundCurrencyCents(monthly * (remaining / total));
}

/** platform_plans row plus the linked vps_plans backup pricing columns. */
export const PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL = `
  SELECT p.*,
         vp.backup_price_monthly AS vps_backup_price_monthly,
         vp.backup_upcharge_monthly AS vps_backup_upcharge_monthly
  FROM platform_plans p
  LEFT JOIN vps_plans vp ON vp.id::text = p.vps_plan_id
`;
