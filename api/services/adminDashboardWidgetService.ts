/**
 * Per-staff admin dashboard widget layout + cheap cockpit aggregates.
 *
 * Layout is stored in `admin_dashboard_widgets` (migration 183). Summary
 * queries reuse existing tables (billing, tickets, sessions, plans) and
 * never invent fake operational data.
 */
import type { Request } from "express";
import { query } from "../lib/database.js";
import { logActivity } from "./activityLogger.js";
import { externalCashReceiptSql } from "../lib/spendAccounting.js";
import { countOpenReminders } from "./adminDashboardItemService.js";

/** Live customer VPS rows only — excludes App Platform hidden rows and terminal statuses. */
function vpsLiveWhere(alias?: string): string {
  const col = alias ? `${alias}.` : "";
  return `
    COALESCE(${col}configuration->>'billingMode', '') <> 'platform_included'
    AND ${col}configuration->>'platformServerId' IS NULL
    AND ${col}id NOT IN (SELECT vps_instance_id FROM platform_servers WHERE vps_instance_id IS NOT NULL)
    AND ${col}status NOT IN ('deleted', 'failed')
  `;
}

export const WIDGET_IDS = [
  "orders_chart",
  "best_sellers",
  "latest_orders",
  "pending_tickets",
  "upcoming_invoices",
  "clients_online",
  "staff_online",
  "tasks",
  "reminders",
  "notes",
] as const;

export type WidgetId = (typeof WIDGET_IDS)[number];

const WIDGET_ID_SET = new Set<string>(WIDGET_IDS);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ONLINE_WINDOW_SQL = `INTERVAL '15 minutes'`;
const UPCOMING_WINDOW_SQL = `INTERVAL '14 days'`;
const ORDERS_CHART_DAYS = 14;

export interface WidgetLayoutItem {
  id: WidgetId;
  visible: boolean;
  order: number;
}

export class WidgetLayoutError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "WidgetLayoutError";
    this.status = status;
  }
}

export function defaultWidgetLayout(): WidgetLayoutItem[] {
  return WIDGET_IDS.map((id, order) => ({ id, visible: true, order }));
}

function isWidgetId(value: unknown): value is WidgetId {
  return typeof value === "string" && WIDGET_ID_SET.has(value);
}

function asNumber(value: unknown, fallback = 0): number {
  if (value == null || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asString(value: unknown, fallback = ""): string {
  if (value == null) return fallback;
  return String(value);
}

function asNullableString(value: unknown): string | null {
  if (value == null || value === "") return null;
  return String(value);
}

/**
 * Merge a stored/posted layout with the catalog. Unknown ids are dropped;
 * missing catalog ids are appended using defaults (visible, after known items).
 * `order` is rewritten 0..n so the array is the source of truth.
 */
export function normalizeWidgetLayout(input: unknown): WidgetLayoutItem[] {
  const defaults = defaultWidgetLayout();
  if (!Array.isArray(input)) {
    return defaults;
  }

  const seen = new Set<WidgetId>();
  const fromInput: WidgetLayoutItem[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    if (!isWidgetId(rec.id) || seen.has(rec.id)) continue;
    seen.add(rec.id);
    fromInput.push({
      id: rec.id,
      visible: rec.visible !== false,
      order: fromInput.length,
    });
  }

  for (const item of defaults) {
    if (seen.has(item.id)) continue;
    fromInput.push({
      id: item.id,
      visible: item.visible,
      order: fromInput.length,
    });
  }

  return fromInput.map((item, order) => ({ ...item, order }));
}

export function parseWidgetLayoutBody(body: unknown): WidgetLayoutItem[] {
  if (body == null || typeof body !== "object") {
    throw new WidgetLayoutError(400, "Request body must be an object");
  }
  const layout = (body as Record<string, unknown>).layout;
  if (layout === undefined) {
    throw new WidgetLayoutError(400, "layout is required");
  }
  if (!Array.isArray(layout)) {
    throw new WidgetLayoutError(400, "layout must be an array");
  }
  return normalizeWidgetLayout(layout);
}

export async function getWidgetLayout(
  userId: string,
): Promise<WidgetLayoutItem[]> {
  if (!UUID_RE.test(userId)) {
    throw new WidgetLayoutError(400, "Invalid user id");
  }

  const result = await query(
    `SELECT layout FROM admin_dashboard_widgets WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  const stored = result.rows?.[0]?.layout;
  return normalizeWidgetLayout(stored);
}

export async function saveWidgetLayout(options: {
  userId: string;
  layout: unknown;
  actorEmail?: string | null;
  organizationId?: string | null;
  req?: Request;
}): Promise<WidgetLayoutItem[]> {
  const { userId, actorEmail, organizationId, req } = options;
  if (!UUID_RE.test(userId)) {
    throw new WidgetLayoutError(400, "Invalid user id");
  }

  if (!Array.isArray(options.layout)) {
    throw new WidgetLayoutError(400, "layout must be an array");
  }
  const layout = normalizeWidgetLayout(options.layout);

  await query(
    `INSERT INTO admin_dashboard_widgets (user_id, layout, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (user_id)
     DO UPDATE SET layout = EXCLUDED.layout, updated_at = NOW()`,
    [userId, JSON.stringify(layout)],
  );

  await logActivity(
    {
      userId,
      organizationId: organizationId ?? null,
      eventType: "admin.dashboard_widgets.updated",
      entityType: "admin_dashboard",
      entityId: userId,
      message: `${actorEmail || "Admin"} updated dashboard widget layout`,
      status: "info",
      metadata: {
        visible: layout.filter((item) => item.visible).map((item) => item.id),
        order: layout.map((item) => item.id),
      },
    },
    req,
  );

  return layout;
}

export interface DashboardSummary {
  income: { month: number; allTime: number };
  cash: number;
  clients: number;
  tickets: { open: number; inProgress: number; urgent: number };
  overdueInvoices: number;
  upcomingPayments: number;
  ordersInProgress: number;
  reminders: { count: number };
  monthlyRevenue: Array<{ month: string; amount: number }>;
  ordersChart: Array<{ day: string; orders: number }>;
  bestSellers: Array<{ product: string; name: string; sold: number }>;
  latestOrders: Array<{
    id: string;
    kind: string;
    label: string;
    status: string;
    createdAt: string;
  }>;
  pendingTickets: Array<{
    id: string;
    subject: string;
    status: string;
    priority: string;
    createdAt: string;
    userEmail: string | null;
  }>;
  upcomingInvoices: Array<{
    id: string;
    kind: string;
    label: string;
    dueAt: string;
    orgName: string | null;
    amount: number | null;
  }>;
  clientsOnline: Array<{
    id: string;
    name: string | null;
    email: string;
    lastActiveAt: string;
  }>;
  staffOnline: Array<{
    id: string;
    name: string | null;
    email: string;
    lastActiveAt: string;
  }>;
}

function lastNMonths(count: number): string[] {
  const months: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const month = String(d.getMonth() + 1).padStart(2, "0");
    months.push(`${d.getFullYear()}-${month}`);
  }
  return months;
}

function lastNDays(count: number): string[] {
  const days: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    days.push(`${d.getFullYear()}-${month}-${day}`);
  }
  return days;
}

async function loadPresence(options: {
  role: "user" | "admin";
  mode: "recent" | "signed_in";
}) {
  const { role, mode } = options;
  const recencySql =
    mode === "recent"
      ? `AND s.last_active_at > NOW() - ${ONLINE_WINDOW_SQL}`
      : "";
  const result = await query(
    `SELECT DISTINCT ON (u.id)
       u.id,
       u.name,
       u.email,
       s.last_active_at
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.revoked_at IS NULL
       AND (s.expires_at IS NULL OR s.expires_at > NOW())
       ${recencySql}
       AND u.role = $1
     ORDER BY u.id, s.last_active_at DESC
     LIMIT 12`,
    [role],
  );
  return (result.rows || []).map((row: Record<string, unknown>) => ({
    id: asString(row.id),
    name: asNullableString(row.name),
    email: asString(row.email),
    lastActiveAt: asString(row.last_active_at),
  }));
}

export async function getDashboardSummary(
  userId: string,
): Promise<DashboardSummary> {
  if (!UUID_RE.test(userId)) {
    throw new WidgetLayoutError(400, "Invalid user id");
  }
  const cashSql = externalCashReceiptSql();
  const months = lastNMonths(6);
  const days = lastNDays(ORDERS_CHART_DAYS);

  const [
    incomeMonthResult,
    incomeAllTimeResult,
    cashResult,
    clientsResult,
    ticketsResult,
    overdueResult,
    upcomingCountResult,
    inProgressResult,
    monthlyRevenueResult,
    ordersChartResult,
    bestSellersResult,
    latestOrdersResult,
    pendingTicketsResult,
    upcomingInvoicesResult,
    clientsOnline,
    staffOnline,
    reminderCount,
  ] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM payment_transactions
       WHERE status = 'completed'
         AND amount > 0
         AND payment_method != 'manual_adjustment'
         AND ${cashSql}
         AND created_at >= date_trunc('month', NOW())`,
    ),
    query(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM payment_transactions
       WHERE status = 'completed'
         AND amount > 0
         AND payment_method != 'manual_adjustment'
         AND ${cashSql}`,
    ),
    query(`SELECT COALESCE(SUM(balance), 0) AS total FROM wallets`),
    query(`SELECT COUNT(*)::int AS total FROM users WHERE role = 'user'`),
    query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'open')::int AS open,
         COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
         COUNT(*) FILTER (WHERE priority = 'urgent')::int AS urgent
       FROM support_tickets
       WHERE archived_at IS NULL
         AND status IN ('open', 'in_progress')`,
    ),
    query(
      `SELECT
         (
           (SELECT COUNT(*) FROM hosting_billing_cycles WHERE status = 'failed')
           + (SELECT COUNT(*) FROM platform_billing_cycles WHERE status = 'failed')
         )::int AS total`,
    ),
    query(
      `SELECT
         (
           (SELECT COUNT(*)
              FROM hosting_subscriptions
             WHERE status = 'active'
               AND next_billing_at IS NOT NULL
               AND next_billing_at BETWEEN NOW() AND NOW() + ${UPCOMING_WINDOW_SQL})
           + (SELECT COUNT(*)
              FROM platform_servers
             WHERE status::text NOT IN ('destroyed', 'suspended')
               AND period_end IS NOT NULL
               AND period_end BETWEEN NOW() AND NOW() + ${UPCOMING_WINDOW_SQL})
         )::int AS total`,
    ),
    query(
      `SELECT
         (
           (SELECT COUNT(*)
              FROM vps_instances
             WHERE ${vpsLiveWhere()}
               AND (
                 lower(status) IN ('provisioning', 'pending', 'building', 'booting', 'rebuilding', 'cloning')
                 OR lower(status) LIKE '%provision%'
               ))
           + (SELECT COUNT(*) FROM hosting_subscriptions WHERE status = 'provisioning')
           + (SELECT COUNT(*) FROM platform_servers WHERE status::text IN ('provisioning', 'installing'))
         )::int AS total`,
    ),
    query(
      `SELECT TO_CHAR(created_at, 'YYYY-MM') AS month, SUM(amount) AS total
       FROM payment_transactions
       WHERE status = 'completed'
         AND amount > 0
         AND ${cashSql}
         AND created_at >= NOW() - INTERVAL '6 months'
       GROUP BY month
       ORDER BY month ASC`,
    ),
    query(
      `SELECT day::text AS day, SUM(cnt)::int AS orders
       FROM (
         SELECT created_at::date AS day, COUNT(*) AS cnt
           FROM vps_instances
          WHERE created_at >= CURRENT_DATE - INTERVAL '${ORDERS_CHART_DAYS - 1} days'
            AND ${vpsLiveWhere()}
          GROUP BY 1
         UNION ALL
         SELECT created_at::date, COUNT(*)
           FROM hosting_subscriptions
          WHERE created_at >= CURRENT_DATE - INTERVAL '${ORDERS_CHART_DAYS - 1} days'
          GROUP BY 1
         UNION ALL
         SELECT created_at::date, COUNT(*)
           FROM platform_servers
          WHERE created_at >= CURRENT_DATE - INTERVAL '${ORDERS_CHART_DAYS - 1} days'
            AND status::text <> 'destroyed'
          GROUP BY 1
       ) counts
       GROUP BY day
       ORDER BY day ASC`,
    ),
    query(
      `SELECT product, name, sold FROM (
         SELECT 'vps'::text AS product, COALESCE(vp.name, 'VPS') AS name, COUNT(*)::int AS sold
           FROM vps_instances v
           LEFT JOIN vps_plans vp
             ON (vp.id::text = v.plan_id OR vp.provider_plan_id = v.plan_id)
          WHERE ${vpsLiveWhere("v")}
          GROUP BY 1, 2
         UNION ALL
         SELECT 'hosting', COALESCE(hp.name, 'Hosting'), COUNT(*)::int
           FROM hosting_subscriptions hs
           LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
          WHERE hs.status <> 'cancelled'
          GROUP BY 1, 2
         UNION ALL
         SELECT 'platform', COALESCE(pp.name, 'App Platform'), COUNT(*)::int
           FROM platform_servers ps
           LEFT JOIN platform_plans pp ON pp.id = ps.plan_id
          WHERE ps.status::text <> 'destroyed'
          GROUP BY 1, 2
       ) ranked
       WHERE sold > 0
       ORDER BY sold DESC, name ASC
       LIMIT 8`,
    ),
    query(
      `SELECT id, kind, label, status, created_at
       FROM (
         SELECT v.id::text AS id, 'vps'::text AS kind, v.label AS label,
                v.status AS status, v.created_at AS created_at
           FROM vps_instances v
          WHERE ${vpsLiveWhere("v")}
         UNION ALL
         SELECT hs.id::text, 'hosting', COALESCE(NULLIF(hs.domain, ''), 'Hosting'),
                hs.status, hs.created_at
           FROM hosting_subscriptions hs
         UNION ALL
         SELECT ps.id::text, 'platform', ps.label, ps.status::text, ps.created_at
           FROM platform_servers ps
          WHERE ps.status::text <> 'destroyed'
       ) orders
       ORDER BY created_at DESC
       LIMIT 8`,
    ),
    query(
      `SELECT st.id, st.subject, st.status, st.priority, st.created_at, u.email AS user_email
       FROM support_tickets st
       LEFT JOIN users u ON u.id = st.created_by
       WHERE st.archived_at IS NULL
         AND st.status IN ('open', 'in_progress')
       ORDER BY
         CASE st.priority
           WHEN 'urgent' THEN 0
           WHEN 'high' THEN 1
           WHEN 'medium' THEN 2
           ELSE 3
         END,
         st.created_at ASC
       LIMIT 8`,
    ),
    query(
      `SELECT id, kind, label, due_at, org_name, amount
       FROM (
         SELECT hs.id::text AS id,
                'hosting'::text AS kind,
                COALESCE(NULLIF(hs.domain, ''), 'Hosting') AS label,
                hs.next_billing_at AS due_at,
                o.name AS org_name,
                hp.price_monthly AS amount
           FROM hosting_subscriptions hs
           JOIN organizations o ON o.id = hs.organization_id
           LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
          WHERE hs.status = 'active'
            AND hs.next_billing_at IS NOT NULL
            AND hs.next_billing_at BETWEEN NOW() AND NOW() + ${UPCOMING_WINDOW_SQL}
         UNION ALL
         SELECT ps.id::text,
                'platform',
                ps.label,
                ps.period_end,
                o.name,
                pp.price_monthly
           FROM platform_servers ps
           JOIN organizations o ON o.id = ps.organization_id
           LEFT JOIN platform_plans pp ON pp.id = ps.plan_id
          WHERE ps.status::text NOT IN ('destroyed', 'suspended')
            AND ps.period_end IS NOT NULL
            AND ps.period_end BETWEEN NOW() AND NOW() + ${UPCOMING_WINDOW_SQL}
       ) upcoming
       ORDER BY due_at ASC
       LIMIT 8`,
    ),
    loadPresence({ role: "user", mode: "recent" }),
    loadPresence({ role: "admin", mode: "signed_in" }),
    countOpenReminders(userId),
  ]);

  const ticketRow = ticketsResult.rows?.[0] || {};
  const monthlyMap = new Map<string, number>();
  months.forEach((m) => monthlyMap.set(m, 0));
  (monthlyRevenueResult.rows || []).forEach((row: Record<string, unknown>) => {
    const month = asString(row.month);
    if (monthlyMap.has(month)) {
      monthlyMap.set(month, asNumber(row.total));
    }
  });

  const dayMap = new Map<string, number>();
  days.forEach((d) => dayMap.set(d, 0));
  (ordersChartResult.rows || []).forEach((row: Record<string, unknown>) => {
    const day = asString(row.day).slice(0, 10);
    if (dayMap.has(day)) {
      dayMap.set(day, asNumber(row.orders));
    }
  });

  return {
    income: {
      month: asNumber(incomeMonthResult.rows?.[0]?.total),
      allTime: asNumber(incomeAllTimeResult.rows?.[0]?.total),
    },
    cash: asNumber(cashResult.rows?.[0]?.total),
    clients: asNumber(clientsResult.rows?.[0]?.total),
    tickets: {
      open: asNumber(ticketRow.open),
      inProgress: asNumber(ticketRow.in_progress),
      urgent: asNumber(ticketRow.urgent),
    },
    overdueInvoices: asNumber(overdueResult.rows?.[0]?.total),
    upcomingPayments: asNumber(upcomingCountResult.rows?.[0]?.total),
    ordersInProgress: asNumber(inProgressResult.rows?.[0]?.total),
    reminders: { count: reminderCount },
    monthlyRevenue: months.map((month) => ({
      month,
      amount: monthlyMap.get(month) ?? 0,
    })),
    ordersChart: days.map((day) => ({
      day,
      orders: dayMap.get(day) ?? 0,
    })),
    bestSellers: (bestSellersResult.rows || []).map(
      (row: Record<string, unknown>) => ({
        product: asString(row.product),
        name: asString(row.name),
        sold: asNumber(row.sold),
      }),
    ),
    latestOrders: (latestOrdersResult.rows || []).map(
      (row: Record<string, unknown>) => ({
        id: asString(row.id),
        kind: asString(row.kind),
        label: asString(row.label),
        status: asString(row.status),
        createdAt: asString(row.created_at),
      }),
    ),
    pendingTickets: (pendingTicketsResult.rows || []).map(
      (row: Record<string, unknown>) => ({
        id: asString(row.id),
        subject: asString(row.subject),
        status: asString(row.status),
        priority: asString(row.priority),
        createdAt: asString(row.created_at),
        userEmail: asNullableString(row.user_email),
      }),
    ),
    upcomingInvoices: (upcomingInvoicesResult.rows || []).map(
      (row: Record<string, unknown>) => ({
        id: asString(row.id),
        kind: asString(row.kind),
        label: asString(row.label),
        dueAt: asString(row.due_at),
        orgName: asNullableString(row.org_name),
        amount: row.amount == null ? null : asNumber(row.amount),
      }),
    ),
    clientsOnline,
    staffOnline,
  };
}
