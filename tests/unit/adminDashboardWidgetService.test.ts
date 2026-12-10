import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Unit tests for admin dashboard widget layout + cockpit summary.
 * DB and activity logging are mocked — never hits a real database.
 */

const dbCalls: { text: string; params?: unknown[] }[] = [];
let storedLayout: unknown = null;
let shouldThrow = false;

vi.mock("../../api/lib/database.js", () => ({
  query: async (text: string, params?: unknown[]) => {
    if (shouldThrow) throw new Error("db down");
    dbCalls.push({ text, params });
    const sql = text.replace(/\s+/g, " ");

    if (sql.includes("SELECT layout FROM admin_dashboard_widgets")) {
      return { rows: storedLayout == null ? [] : [{ layout: storedLayout }] };
    }
    if (sql.includes("INSERT INTO admin_dashboard_widgets")) {
      storedLayout = JSON.parse(String(params?.[1] ?? "[]"));
      return { rows: [] };
    }
    if (sql.includes("DISTINCT ON (u.id)")) {
      const role = params?.[0];
      return {
        rows:
          role === "admin"
            ? [
                {
                  id: "admin-1",
                  name: "Ada",
                  email: "ada@example.com",
                  last_active_at: "2026-09-18T12:00:00.000Z",
                },
              ]
            : [
                {
                  id: "user-1",
                  name: "Lin",
                  email: "lin@example.com",
                  last_active_at: "2026-09-18T12:01:00.000Z",
                },
              ],
      };
    }
    if (sql.includes("FILTER (WHERE status = 'open')")) {
      return { rows: [{ open: "4", in_progress: "2", urgent: "1" }] };
    }
    if (sql.includes("TO_CHAR(created_at, 'YYYY-MM')")) {
      return { rows: [{ month: "2026-09", total: "12.5" }] };
    }
    if (sql.includes("SUM(cnt)::int AS orders")) {
      return { rows: [{ day: "2026-09-18", orders: "3" }] };
    }
    if (sql.includes("SELECT product, name, sold")) {
      return { rows: [{ product: "vps", name: "Nanode 1GB", sold: "7" }] };
    }
    if (sql.includes("st.subject")) {
      return {
        rows: [
          {
            id: "t-1",
            subject: "Disk full",
            status: "open",
            priority: "urgent",
            created_at: "2026-09-18T10:00:00.000Z",
            user_email: "lin@example.com",
          },
        ],
      };
    }
    if (sql.includes("due_at")) {
      return {
        rows: [
          {
            id: "inv-1",
            kind: "hosting",
            label: "example.com",
            due_at: "2026-09-20T00:00:00.000Z",
            org_name: "Acme",
            amount: "9.99",
          },
        ],
      };
    }
    if (sql.includes("kind, label, status, created_at")) {
      return {
        rows: [
          {
            id: "ord-1",
            kind: "vps",
            label: "web-1",
            status: "provisioning",
            created_at: "2026-09-18T09:00:00.000Z",
          },
        ],
      };
    }
    if (sql.includes("item_type = 'reminder'")) {
      return { rows: [{ total: 3 }] };
    }
    if (sql.includes("FROM wallets")) {
      return { rows: [{ total: "42.5" }] };
    }
    if (sql.includes("FROM users WHERE role = 'user'")) {
      return { rows: [{ total: "11" }] };
    }
    if (sql.includes("date_trunc('month'")) {
      return { rows: [{ total: "8.25" }] };
    }
    if (sql.includes("hosting_billing_cycles WHERE status = 'failed'")) {
      return { rows: [{ total: "2" }] };
    }
    if (sql.includes("next_billing_at BETWEEN NOW()")) {
      return { rows: [{ total: "5" }] };
    }
    if (sql.includes("status = 'provisioning'")) {
      return { rows: [{ total: "3" }] };
    }
    return { rows: [{ total: "100.1" }] };
  },
}));

const logActivity = vi.fn(async () => {});
vi.mock("../../api/services/activityLogger.js", () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
}));

import {
  WIDGET_IDS,
  WidgetLayoutError,
  defaultWidgetLayout,
  getDashboardSummary,
  getWidgetLayout,
  normalizeWidgetLayout,
  parseWidgetLayoutBody,
  saveWidgetLayout,
} from "../../api/services/adminDashboardWidgetService.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  dbCalls.length = 0;
  storedLayout = null;
  shouldThrow = false;
  logActivity.mockClear();
});

describe("defaultWidgetLayout / normalizeWidgetLayout", () => {
  it("returns every catalog widget visible in catalog order", () => {
    const layout = defaultWidgetLayout();
    expect(layout.map((item) => item.id)).toEqual([...WIDGET_IDS]);
    expect(layout.every((item) => item.visible)).toBe(true);
    expect(layout.map((item) => item.order)).toEqual(
      WIDGET_IDS.map((_, i) => i),
    );
  });

  it("falls back to defaults for non-arrays", () => {
    expect(normalizeWidgetLayout(null).map((item) => item.id)).toEqual([
      ...WIDGET_IDS,
    ]);
    expect(normalizeWidgetLayout({}).map((item) => item.id)).toEqual([
      ...WIDGET_IDS,
    ]);
  });

  it("drops unknown ids, ignores duplicates, and appends missing catalog ids", () => {
    const layout = normalizeWidgetLayout([
      { id: "notes", visible: false },
      { id: "not-a-widget", visible: true },
      { id: "notes", visible: true },
      { id: "pending_tickets", visible: true },
    ]);
    expect(layout[0]).toMatchObject({ id: "notes", visible: false, order: 0 });
    expect(layout[1]).toMatchObject({
      id: "pending_tickets",
      visible: true,
      order: 1,
    });
    expect(layout.map((item) => item.id)).toEqual([
      "notes",
      "pending_tickets",
      ...WIDGET_IDS.filter((id) => id !== "notes" && id !== "pending_tickets"),
    ]);
    expect(layout).toHaveLength(WIDGET_IDS.length);
  });

  it("treats omitted visible as true", () => {
    const layout = normalizeWidgetLayout([{ id: "tasks" }]);
    expect(layout[0]).toMatchObject({ id: "tasks", visible: true });
  });
});

describe("parseWidgetLayoutBody", () => {
  it("requires an object with a layout array", () => {
    expect(() => parseWidgetLayoutBody(null)).toThrow(WidgetLayoutError);
    expect(() => parseWidgetLayoutBody({})).toThrow(/layout is required/);
    expect(() => parseWidgetLayoutBody({ layout: "nope" })).toThrow(
      /layout must be an array/,
    );
  });

  it("normalizes a posted layout array", () => {
    const layout = parseWidgetLayoutBody({
      layout: [{ id: "orders_chart", visible: false }],
    });
    expect(layout[0]).toMatchObject({ id: "orders_chart", visible: false });
    expect(layout).toHaveLength(WIDGET_IDS.length);
  });
});

describe("getWidgetLayout", () => {
  it("rejects a non-uuid user id", async () => {
    await expect(getWidgetLayout("not-a-uuid")).rejects.toMatchObject({
      status: 400,
    });
    expect(dbCalls).toHaveLength(0);
  });

  it("returns catalog defaults when the staff has no row", async () => {
    const layout = await getWidgetLayout(USER_ID);
    expect(layout).toEqual(defaultWidgetLayout());
    expect(dbCalls[0].params).toEqual([USER_ID]);
  });

  it("normalizes a stored layout", async () => {
    storedLayout = [{ id: "best_sellers", visible: false }];
    const layout = await getWidgetLayout(USER_ID);
    expect(layout[0]).toMatchObject({ id: "best_sellers", visible: false });
    expect(layout).toHaveLength(WIDGET_IDS.length);
  });
});

describe("saveWidgetLayout", () => {
  it("upserts JSON layout and writes an activity log", async () => {
    const layout = await saveWidgetLayout({
      userId: USER_ID,
      layout: [{ id: "notes", visible: false }],
      actorEmail: "ada@example.com",
      organizationId: "org-1",
    });
    const insert = dbCalls.find((c) =>
      c.text.includes("INSERT INTO admin_dashboard_widgets"),
    );
    expect(insert).toBeTruthy();
    expect(insert!.params?.[0]).toBe(USER_ID);
    const persisted = JSON.parse(String(insert!.params?.[1]));
    expect(persisted[0]).toMatchObject({ id: "notes", visible: false });
    expect(logActivity).toHaveBeenCalledTimes(1);
    expect(logActivity.mock.calls[0][0]).toMatchObject({
      userId: USER_ID,
      eventType: "admin.dashboard_widgets.updated",
      entityType: "admin_dashboard",
      organizationId: "org-1",
    });
    expect(layout[0].id).toBe("notes");
  });

  it("rejects a non-array layout", async () => {
    await expect(
      saveWidgetLayout({ userId: USER_ID, layout: { id: "notes" } }),
    ).rejects.toMatchObject({ status: 400 });
    expect(logActivity).not.toHaveBeenCalled();
  });
});

describe("getDashboardSummary", () => {
  it("maps cheap aggregate queries without inventing operational rows", async () => {
    const summary = await getDashboardSummary(USER_ID);
    expect(summary.income.month).toBe(8.25);
    expect(summary.cash).toBe(42.5);
    expect(summary.clients).toBe(11);
    expect(summary.tickets).toEqual({ open: 4, inProgress: 2, urgent: 1 });
    expect(summary.overdueInvoices).toBe(2);
    expect(summary.upcomingPayments).toBe(5);
    expect(summary.ordersInProgress).toBe(3);
    expect(summary.reminders).toEqual({ count: 3 });
    expect(summary.bestSellers[0]).toMatchObject({
      product: "vps",
      name: "Nanode 1GB",
      sold: 7,
    });
    expect(summary.pendingTickets[0].subject).toBe("Disk full");
    expect(summary.upcomingInvoices[0].label).toBe("example.com");
    expect(summary.latestOrders[0].kind).toBe("vps");
    expect(summary.clientsOnline[0].email).toBe("lin@example.com");
    expect(summary.staffOnline[0].email).toBe("ada@example.com");
    expect(summary.monthlyRevenue).toHaveLength(6);
    expect(summary.ordersChart).toHaveLength(14);
    expect(
      dbCalls.some((c) => c.text.includes("FROM payment_transactions")),
    ).toBe(true);
    expect(dbCalls.some((c) => c.text.includes("FROM support_tickets"))).toBe(
      true,
    );
    expect(
      dbCalls.some(
        (c) =>
          c.text.includes("admin_dashboard_items") &&
          c.text.includes("item_type = 'reminder'"),
      ),
    ).toBe(true);
  });

  it("rejects a non-uuid user id", async () => {
    await expect(getDashboardSummary("nope")).rejects.toMatchObject({
      status: 400,
    });
  });
});
