import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Unit tests for per-staff admin cockpit items (reminders, tasks, notes).
 * DB and activity logging are mocked — never hits a real database.
 */

const dbCalls: { text: string; params?: unknown[] }[] = [];
const items = new Map<string, Record<string, unknown>>();
let shouldThrow = false;

vi.mock("../../api/lib/database.js", () => ({
  query: async (text: string, params?: unknown[]) => {
    if (shouldThrow) throw new Error("db down");
    dbCalls.push({ text, params });
    const sql = text.replace(/\s+/g, " ");

    if (sql.includes("INSERT INTO admin_dashboard_items")) {
      const id = "22222222-2222-4222-8222-222222222222";
      const row = {
        id,
        user_id: params?.[0],
        organization_id: params?.[1],
        item_type: params?.[2],
        title: params?.[3],
        body: params?.[4],
        due_at: params?.[5],
        link_kind: params?.[6],
        link_id: params?.[7],
        completed_at: null,
        created_at: "2026-09-18T12:00:00.000Z",
        updated_at: "2026-09-18T12:00:00.000Z",
        link_label: null,
      };
      items.set(id, row);
      return { rows: [{ id }] };
    }

    if (sql.includes("FROM admin_dashboard_items i") && sql.includes("WHERE i.id = $1")) {
      const id = String(params?.[0]);
      const userId = params?.[1];
      const row = items.get(id);
      if (!row || row.user_id !== userId) return { rows: [] };
      return { rows: [row] };
    }

    if (sql.includes("FROM admin_dashboard_items i") && sql.includes("i.user_id = $1")) {
      const userId = params?.[0];
      const typeFilter = params?.[1];
      const rows = [...items.values()].filter((row) => {
        if (row.user_id !== userId) return false;
        if (typeFilter && row.item_type !== typeFilter) return false;
        if (row.item_type !== "note" && row.completed_at) return false;
        return true;
      });
      return { rows };
    }

    if (sql.includes("UPDATE admin_dashboard_items")) {
      const id = String(params?.[params.length - 2]);
      const userId = params?.[params.length - 1];
      const row = items.get(id);
      if (!row || row.user_id !== userId) return { rows: [] };
      const sqlLower = sql;
      if (sqlLower.includes("title =")) {
        const idx = setsIndex(sql, "title");
        if (idx >= 0) row.title = params?.[idx];
      }
      if (sqlLower.includes("body =")) {
        const idx = setsIndex(sql, "body");
        if (idx >= 0) row.body = params?.[idx];
      }
      if (sqlLower.includes("completed_at =")) {
        const idx = setsIndex(sql, "completed_at");
        if (idx >= 0) row.completed_at = params?.[idx];
      }
      row.updated_at = "2026-09-18T13:00:00.000Z";
      return { rows: [] };
    }

    if (sql.includes("DELETE FROM admin_dashboard_items")) {
      const id = String(params?.[0]);
      const userId = params?.[1];
      const row = items.get(id);
      if (row && row.user_id === userId) items.delete(id);
      return { rows: [] };
    }

    if (sql.includes("COUNT(*)::int AS total") && sql.includes("admin_dashboard_items")) {
      const userId = params?.[0];
      const total = [...items.values()].filter(
        (row) =>
          row.user_id === userId &&
          row.item_type === "reminder" &&
          !row.completed_at,
      ).length;
      return { rows: [{ total }] };
    }

    if (sql.includes("FROM support_tickets") && sql.includes("SELECT id, subject")) {
      return {
        rows: [{ id: "33333333-3333-4333-8333-333333333333", subject: "Disk full" }],
      };
    }

    if (sql.includes("SELECT id FROM support_tickets")) {
      const id = String(params?.[0]);
      return id === "33333333-3333-4333-8333-333333333333"
        ? { rows: [{ id }] }
        : { rows: [] };
    }

    if (sql.includes("SELECT id FROM users WHERE id = $1 AND role = 'user'")) {
      const id = String(params?.[0]);
      return id === "44444444-4444-4444-8444-444444444444"
        ? { rows: [{ id }] }
        : { rows: [] };
    }

    if (sql.includes("FROM users u") && sql.includes("u.role = 'user'")) {
      return {
        rows: [
          {
            id: "44444444-4444-4444-8444-444444444444",
            name: "Lin",
            email: "lin@example.com",
          },
        ],
      };
    }

    return { rows: [] };
  },
}));

function setsIndex(sql: string, column: string): number {
  const match = sql.match(new RegExp(`${column} = \\$(\\d+)`));
  if (!match) return -1;
  return Number(match[1]) - 1;
}

const logActivity = vi.fn(async () => {});
vi.mock("../../api/services/activityLogger.js", () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
}));

import {
  DashboardItemError,
  countOpenReminders,
  createDashboardItem,
  deleteDashboardItem,
  listDashboardItems,
  parseItemCreateBody,
  parseItemPatchBody,
  updateDashboardItem,
} from "../../api/services/adminDashboardItemService.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TICKET_ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  dbCalls.length = 0;
  items.clear();
  shouldThrow = false;
  logActivity.mockClear();
});

describe("parseItemCreateBody", () => {
  it("requires type, title, and a due date for reminders", () => {
    expect(() => parseItemCreateBody(null)).toThrow(DashboardItemError);
    expect(() => parseItemCreateBody({ type: "reminder", title: "Call" })).toThrow(
      /dueAt is required/,
    );
    const input = parseItemCreateBody({
      type: "reminder",
      title: "  Call back  ",
      dueAt: "2026-09-20T15:00:00.000Z",
    });
    expect(input).toMatchObject({
      type: "reminder",
      title: "Call back",
      dueAt: "2026-09-20T15:00:00.000Z",
      linkKind: null,
      linkId: null,
    });
  });

  it("rejects notes with due dates or links", () => {
    expect(() =>
      parseItemCreateBody({
        type: "note",
        title: "Scratch",
        dueAt: "2026-09-20T15:00:00.000Z",
      }),
    ).toThrow(/Notes cannot have a due date or link/);
  });

  it("rejects task links", () => {
    expect(() =>
      parseItemCreateBody({
        type: "task",
        title: "Do it",
        linkKind: "ticket",
        linkId: TICKET_ID,
      }),
    ).toThrow(/Only reminders can link/);
  });
});

describe("parseItemPatchBody", () => {
  it("requires at least one field", () => {
    expect(() => parseItemPatchBody({})).toThrow(/No fields to update/);
  });

  it("accepts completed toggles", () => {
    expect(parseItemPatchBody({ completed: true })).toEqual({ completed: true });
  });
});

describe("create / list / complete / delete", () => {
  it("creates a reminder, logs activity, and counts it as open", async () => {
    const item = await createDashboardItem({
      userId: USER_ID,
      organizationId: "org-1",
      actorEmail: "ada@example.com",
      input: parseItemCreateBody({
        type: "reminder",
        title: "Follow up",
        dueAt: "2026-09-21T12:00:00.000Z",
        linkKind: "ticket",
        linkId: TICKET_ID,
      }),
    });
    expect(item.type).toBe("reminder");
    expect(item.title).toBe("Follow up");
    expect(item.linkKind).toBe("ticket");
    expect(item.linkHref).toBe("/admin/support");
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "admin.dashboard_item.created",
        entityType: "admin_dashboard_item",
        organizationId: "org-1",
      }),
      undefined,
    );
    expect(await countOpenReminders(USER_ID)).toBe(1);

    const listed = await listDashboardItems(USER_ID);
    expect(listed.items).toHaveLength(1);
    expect(listed.tickets[0].subject).toBe("Disk full");
    expect(listed.clients[0].email).toBe("lin@example.com");
  });

  it("completes a task and stops listing it", async () => {
    const created = await createDashboardItem({
      userId: USER_ID,
      input: parseItemCreateBody({ type: "task", title: "Ship it" }),
    });
    const updated = await updateDashboardItem({
      userId: USER_ID,
      itemId: created.id,
      patch: { completed: true },
    });
    expect(updated.completedAt).toBeTruthy();
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "admin.dashboard_item.completed",
      }),
      undefined,
    );
    const listed = await listDashboardItems(USER_ID, "task");
    expect(listed.items).toHaveLength(0);
  });

  it("saves a note and deletes it", async () => {
    const created = await createDashboardItem({
      userId: USER_ID,
      input: parseItemCreateBody({
        type: "note",
        title: "Desk note",
        body: "Check invoices",
      }),
    });
    expect(created.body).toBe("Check invoices");
    await deleteDashboardItem({ userId: USER_ID, itemId: created.id });
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "admin.dashboard_item.deleted" }),
      undefined,
    );
    const listed = await listDashboardItems(USER_ID, "note");
    expect(listed.items).toHaveLength(0);
  });

  it("rejects completing a note", async () => {
    const created = await createDashboardItem({
      userId: USER_ID,
      input: parseItemCreateBody({ type: "note", title: "Nope" }),
    });
    await expect(
      updateDashboardItem({
        userId: USER_ID,
        itemId: created.id,
        patch: { completed: true },
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rejects a missing client link target", async () => {
    await expect(
      createDashboardItem({
        userId: USER_ID,
        input: parseItemCreateBody({
          type: "reminder",
          title: "Ping",
          dueAt: "2026-09-21T12:00:00.000Z",
          linkKind: "client",
          linkId: "55555555-5555-4555-8555-555555555555",
        }),
      }),
    ).rejects.toMatchObject({ status: 400, message: "Client not found" });
  });

  it("rejects a non-uuid staff id", async () => {
    await expect(countOpenReminders("nope")).rejects.toMatchObject({
      status: 400,
    });
  });
});
