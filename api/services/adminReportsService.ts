/**
 * Admin period-over-period reports (Track B9).
 *
 * Reads existing tables only — no synthetic/demo figures. Range is half-open
 * `[from, toExclusive)` in UTC. Date-only `from`/`to` query values are
 * inclusive calendar days (`to` inclusive → `toExclusive` = next UTC day).
 * The previous period is the same length immediately before `from`.
 */
import { query } from "../lib/database.js";
import { externalCashReceiptSql } from "../lib/spendAccounting.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

export class AdminReportPeriodError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminReportPeriodError";
  }
}

export interface PeriodCompare {
  current: number;
  previous: number;
  delta: number;
  /** Percent change vs previous. `null` when previous is 0 and current is not. */
  deltaPercent: number | null;
}

export interface ReportRange {
  from: string;
  toExclusive: string;
  previousFrom: string;
  previousToExclusive: string;
  fromDate: string;
  toDate: string;
  previousFromDate: string;
  previousToDate: string;
  days: number;
}

export interface AdminReport {
  range: ReportRange;
  clients: {
    newUsers: PeriodCompare;
    newOrganizations: PeriodCompare;
    usersAsOfEnd: PeriodCompare;
    organizationsAsOfEnd: PeriodCompare;
  };
  services: {
    vpsCreated: PeriodCompare;
    vpsActiveAsOfEnd: PeriodCompare;
    hostingCreated: PeriodCompare;
    hostingActiveAsOfEnd: PeriodCompare;
    platformCreated: PeriodCompare;
    platformActiveAsOfEnd: PeriodCompare;
    activeTotalAsOfEnd: PeriodCompare;
  };
  invoices: {
    count: PeriodCompare;
    totalAmount: PeriodCompare;
    revenue: PeriodCompare;
    transactionCount: PeriodCompare;
  };
  support: {
    opened: PeriodCompare;
    closed: PeriodCompare;
    resolved: PeriodCompare;
  };
}

export interface ReportPeriodInput {
  from?: string;
  to?: string;
}

export interface ParsedReportPeriod {
  from: Date;
  toExclusive: Date;
  previousFrom: Date;
  previousToExclusive: Date;
  days: number;
  fromDate: string;
  toDate: string;
  previousFromDate: string;
  previousToDate: string;
}

function ymdUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function startOfUtcDayFromYmd(ymd: string): Date {
  const [year, month, day] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new AdminReportPeriodError(`Invalid date '${ymd}'`);
  }
  return dt;
}

function addUtcDays(d: Date, days: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days));
}

function parseYmdInput(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AdminReportPeriodError(`Invalid ${label} date`);
  }
  if (DATE_ONLY.test(trimmed)) return trimmed;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) {
    throw new AdminReportPeriodError(`Invalid ${label} date`);
  }
  return ymdUtc(dt);
}

export function comparePeriod(current: number, previous: number): PeriodCompare {
  const c = Number(current) || 0;
  const p = Number(previous) || 0;
  const delta = c - p;
  let deltaPercent: number | null;
  if (p === 0) {
    deltaPercent = c === 0 ? 0 : null;
  } else {
    deltaPercent = Math.round((delta / p) * 10000) / 100;
  }
  return { current: c, previous: p, delta, deltaPercent };
}

export function parseReportPeriod(
  input: ReportPeriodInput = {},
  now: Date = new Date(),
): ParsedReportPeriod {
  const todayYmd = ymdUtc(now);
  const defaultToExclusive = addUtcDays(startOfUtcDayFromYmd(todayYmd), 1);
  const defaultFrom = addUtcDays(defaultToExclusive, -DEFAULT_DAYS);

  const fromYmd = input.from ? parseYmdInput(input.from, "from") : ymdUtc(defaultFrom);
  const toYmd = input.to ? parseYmdInput(input.to, "to") : todayYmd;

  const from = startOfUtcDayFromYmd(fromYmd);
  const toExclusive = addUtcDays(startOfUtcDayFromYmd(toYmd), 1);

  if (from.getTime() >= toExclusive.getTime()) {
    throw new AdminReportPeriodError("`from` must be before `to`");
  }

  const days = Math.round((toExclusive.getTime() - from.getTime()) / MS_PER_DAY);
  if (days > MAX_DAYS) {
    throw new AdminReportPeriodError(`Range cannot exceed ${MAX_DAYS} days`);
  }

  const previousToExclusive = from;
  const previousFrom = addUtcDays(from, -days);
  const previousToDate = ymdUtc(addUtcDays(previousToExclusive, -1));

  return {
    from,
    toExclusive,
    previousFrom,
    previousToExclusive,
    days,
    fromDate: fromYmd,
    toDate: toYmd,
    previousFromDate: ymdUtc(previousFrom),
    previousToDate,
  };
}

function toRange(period: ParsedReportPeriod): ReportRange {
  return {
    from: period.from.toISOString(),
    toExclusive: period.toExclusive.toISOString(),
    previousFrom: period.previousFrom.toISOString(),
    previousToExclusive: period.previousToExclusive.toISOString(),
    fromDate: period.fromDate,
    toDate: period.toDate,
    previousFromDate: period.previousFromDate,
    previousToDate: period.previousToDate,
    days: period.days,
  };
}

function bounds(period: ParsedReportPeriod): Date[] {
  return [period.from, period.toExclusive, period.previousFrom, period.previousToExclusive];
}

/** Highest `$N` in `sql`. Postgres rejects bind lists longer than this. */
function highestPlaceholderIndex(sql: string): number {
  let max = 0;
  const re = /\$(\d+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sql)) !== null) {
    const n = Number(match[1]);
    if (n > max) max = n;
  }
  return max;
}

function bindParamsForSql<T>(sql: string, params: T[]): T[] {
  const n = highestPlaceholderIndex(sql);
  return n > 0 ? params.slice(0, n) : params;
}

async function pair(
  sql: string,
  params: Date[],
): Promise<{ current: number; previous: number; row: Record<string, unknown> }> {
  const result = await query(sql, bindParamsForSql(sql, params));
  const row = (result.rows?.[0] ?? {}) as Record<string, unknown>;
  return {
    current: Number(row.current) || 0,
    previous: Number(row.previous) || 0,
    row,
  };
}

const CREATED_FILTER = `created_at >= $1 AND created_at < $2`;
const PREV_CREATED_FILTER = `created_at >= $3 AND created_at < $4`;

/**
 * Snapshot "still a live service at bound T":
 * created before T, and not torn down before T.
 */
const VPS_ACTIVE_AT = (bound: "$1" | "$2") =>
  `created_at < ${bound}
     AND (
       CASE
         WHEN deleted_at IS NOT NULL THEN deleted_at >= ${bound}
         ELSE status NOT IN ('deleted', 'terminated')
       END
     )`;

const HOSTING_ACTIVE_AT = (bound: "$1" | "$2") =>
  `created_at < ${bound}
     AND (
       CASE
         WHEN cancelled_at IS NOT NULL THEN cancelled_at >= ${bound}
         ELSE status IN ('active', 'suspended')
       END
     )`;

/** destroyed_at is not stored; status='destroyed' uses updated_at as the destroy instant. */
const PLATFORM_ACTIVE_AT = (bound: "$1" | "$2") =>
  `created_at < ${bound}
     AND NOT (status = 'destroyed' AND updated_at < ${bound})`;

export async function getAdminReport(input: ReportPeriodInput = {}, now?: Date): Promise<AdminReport> {
  const period = parseReportPeriod(input, now);
  const params = bounds(period);
  const cash = externalCashReceiptSql();

  const [
    newUsers,
    newOrganizations,
    usersAsOf,
    orgsAsOf,
    vpsCreated,
    vpsActive,
    hostingCreated,
    hostingActive,
    platformCreated,
    platformActive,
    invoices,
    revenue,
    transactions,
    ticketsOpened,
    ticketsClosed,
    ticketsResolved,
  ] = await Promise.all([
    pair(
      `-- report:clients.newUsers
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM users
       WHERE role = 'user'`,
      params,
    ),
    pair(
      `-- report:clients.newOrganizations
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM organizations`,
      params,
    ),
    pair(
      `-- report:clients.usersAsOfEnd
       SELECT
         COUNT(*) FILTER (WHERE role = 'user' AND created_at < $2)::int AS current,
         COUNT(*) FILTER (WHERE role = 'user' AND created_at < $1)::int AS previous
       FROM users`,
      params,
    ),
    pair(
      `-- report:clients.organizationsAsOfEnd
       SELECT
         COUNT(*) FILTER (WHERE created_at < $2)::int AS current,
         COUNT(*) FILTER (WHERE created_at < $1)::int AS previous
       FROM organizations`,
      params,
    ),
    pair(
      `-- report:services.vpsCreated
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM vps_instances`,
      params,
    ),
    pair(
      `-- report:services.vpsActiveAsOfEnd
       SELECT
         COUNT(*) FILTER (WHERE ${VPS_ACTIVE_AT("$2")})::int AS current,
         COUNT(*) FILTER (WHERE ${VPS_ACTIVE_AT("$1")})::int AS previous
       FROM vps_instances`,
      params,
    ),
    pair(
      `-- report:services.hostingCreated
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM hosting_subscriptions`,
      params,
    ),
    pair(
      `-- report:services.hostingActiveAsOfEnd
       SELECT
         COUNT(*) FILTER (WHERE ${HOSTING_ACTIVE_AT("$2")})::int AS current,
         COUNT(*) FILTER (WHERE ${HOSTING_ACTIVE_AT("$1")})::int AS previous
       FROM hosting_subscriptions`,
      params,
    ),
    pair(
      `-- report:services.platformCreated
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM platform_servers`,
      params,
    ),
    pair(
      `-- report:services.platformActiveAsOfEnd
       SELECT
         COUNT(*) FILTER (WHERE ${PLATFORM_ACTIVE_AT("$2")})::int AS current,
         COUNT(*) FILTER (WHERE ${PLATFORM_ACTIVE_AT("$1")})::int AS previous
       FROM platform_servers`,
      params,
    ),
    pair(
      `-- report:invoices.count
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous,
         COALESCE(SUM(total_amount) FILTER (WHERE ${CREATED_FILTER}), 0) AS current_amount,
         COALESCE(SUM(total_amount) FILTER (WHERE ${PREV_CREATED_FILTER}), 0) AS previous_amount
       FROM billing_invoices`,
      params,
    ),
    pair(
      `-- report:invoices.revenue
       SELECT
         COALESCE(SUM(amount) FILTER (WHERE ${CREATED_FILTER}), 0) AS current,
         COALESCE(SUM(amount) FILTER (WHERE ${PREV_CREATED_FILTER}), 0) AS previous
       FROM payment_transactions
       WHERE status = 'completed'
         AND amount > 0
         AND payment_method != 'manual_adjustment'
         AND ${cash}`,
      params,
    ),
    pair(
      `-- report:invoices.transactionCount
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM payment_transactions
       WHERE status = 'completed'
         AND amount > 0
         AND payment_method != 'manual_adjustment'
         AND ${cash}`,
      params,
    ),
    pair(
      `-- report:support.opened
       SELECT
         COUNT(*) FILTER (WHERE ${CREATED_FILTER})::int AS current,
         COUNT(*) FILTER (WHERE ${PREV_CREATED_FILTER})::int AS previous
       FROM support_tickets`,
      params,
    ),
    pair(
      `-- report:support.closed
       SELECT
         COUNT(*) FILTER (WHERE closed_at >= $1 AND closed_at < $2)::int AS current,
         COUNT(*) FILTER (WHERE closed_at >= $3 AND closed_at < $4)::int AS previous
       FROM support_tickets`,
      params,
    ),
    pair(
      `-- report:support.resolved
       SELECT
         COUNT(*) FILTER (WHERE resolved_at >= $1 AND resolved_at < $2)::int AS current,
         COUNT(*) FILTER (WHERE resolved_at >= $3 AND resolved_at < $4)::int AS previous
       FROM support_tickets`,
      params,
    ),
  ]);

  const invoiceAmounts = comparePeriod(
    Number(invoices.row.current_amount) || 0,
    Number(invoices.row.previous_amount) || 0,
  );

  const vpsActiveCmp = comparePeriod(vpsActive.current, vpsActive.previous);
  const hostingActiveCmp = comparePeriod(hostingActive.current, hostingActive.previous);
  const platformActiveCmp = comparePeriod(platformActive.current, platformActive.previous);

  return {
    range: toRange(period),
    clients: {
      newUsers: comparePeriod(newUsers.current, newUsers.previous),
      newOrganizations: comparePeriod(newOrganizations.current, newOrganizations.previous),
      usersAsOfEnd: comparePeriod(usersAsOf.current, usersAsOf.previous),
      organizationsAsOfEnd: comparePeriod(orgsAsOf.current, orgsAsOf.previous),
    },
    services: {
      vpsCreated: comparePeriod(vpsCreated.current, vpsCreated.previous),
      vpsActiveAsOfEnd: vpsActiveCmp,
      hostingCreated: comparePeriod(hostingCreated.current, hostingCreated.previous),
      hostingActiveAsOfEnd: hostingActiveCmp,
      platformCreated: comparePeriod(platformCreated.current, platformCreated.previous),
      platformActiveAsOfEnd: platformActiveCmp,
      activeTotalAsOfEnd: comparePeriod(
        vpsActiveCmp.current + hostingActiveCmp.current + platformActiveCmp.current,
        vpsActiveCmp.previous + hostingActiveCmp.previous + platformActiveCmp.previous,
      ),
    },
    invoices: {
      count: comparePeriod(invoices.current, invoices.previous),
      totalAmount: invoiceAmounts,
      revenue: comparePeriod(revenue.current, revenue.previous),
      transactionCount: comparePeriod(transactions.current, transactions.previous),
    },
    support: {
      opened: comparePeriod(ticketsOpened.current, ticketsOpened.previous),
      closed: comparePeriod(ticketsClosed.current, ticketsClosed.previous),
      resolved: comparePeriod(ticketsResolved.current, ticketsResolved.previous),
    },
  };
}
