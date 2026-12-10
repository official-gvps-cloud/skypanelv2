import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Unit tests for admin period-over-period reports.
 * DB is mocked — these tests never touch a real database.
 */

type DbCall = { text: string; params?: unknown[] };

const dbCalls: DbCall[] = [];
const resultsByTag: Record<string, Record<string, unknown>> = {};

function tagFromSql(text: string): string | null {
  const match = text.match(/-- report:([a-zA-Z0-9.]+)/);
  return match ? match[1] : null;
}

vi.mock("../../api/lib/database.js", () => ({
  query: async (text: string, params?: unknown[]) => {
    dbCalls.push({ text, params });
    const tag = tagFromSql(text);
    if (tag && resultsByTag[tag]) {
      return { rows: [resultsByTag[tag]] };
    }
    return { rows: [] };
  },
}));

import {
  AdminReportPeriodError,
  comparePeriod,
  getAdminReport,
  parseReportPeriod,
} from "../../api/services/adminReportsService.js";
import { externalCashReceiptSql } from "../../api/lib/spendAccounting.js";

const NOW = new Date("2026-09-18T15:00:00.000Z");

beforeEach(() => {
  dbCalls.length = 0;
  for (const key of Object.keys(resultsByTag)) {
    delete resultsByTag[key];
  }
});

describe("comparePeriod", () => {
  it("computes delta and percent from live values", () => {
    expect(comparePeriod(12, 8)).toEqual({
      current: 12,
      previous: 8,
      delta: 4,
      deltaPercent: 50,
    });
  });

  it("returns null percent when previous is 0 and current is not", () => {
    expect(comparePeriod(5, 0)).toMatchObject({
      current: 5,
      previous: 0,
      delta: 5,
      deltaPercent: null,
    });
  });

  it("returns 0 percent when both sides are 0", () => {
    expect(comparePeriod(0, 0).deltaPercent).toBe(0);
  });

  it("treats missing numbers as zero rather than inventing totals", () => {
    expect(comparePeriod(Number.NaN, undefined as unknown as number)).toEqual({
      current: 0,
      previous: 0,
      delta: 0,
      deltaPercent: 0,
    });
  });
});

describe("parseReportPeriod", () => {
  it("defaults to the last 30 UTC calendar days including today", () => {
    const period = parseReportPeriod({}, NOW);
    expect(period.fromDate).toBe("2026-08-20");
    expect(period.toDate).toBe("2026-09-18");
    expect(period.from.toISOString()).toBe("2026-08-20T00:00:00.000Z");
    expect(period.toExclusive.toISOString()).toBe("2026-09-19T00:00:00.000Z");
    expect(period.days).toBe(30);
    expect(period.previousFrom.toISOString()).toBe("2026-07-21T00:00:00.000Z");
    expect(period.previousToExclusive.toISOString()).toBe("2026-08-20T00:00:00.000Z");
    expect(period.previousToDate).toBe("2026-08-19");
  });

  it("treats YYYY-MM-DD to as an inclusive UTC day", () => {
    const period = parseReportPeriod({ from: "2026-09-01", to: "2026-09-30" }, NOW);
    expect(period.days).toBe(30);
    expect(period.toExclusive.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    expect(period.previousFromDate).toBe("2026-08-02");
    expect(period.previousToDate).toBe("2026-08-31");
  });

  it("accepts ISO datetimes by taking the UTC calendar date", () => {
    const period = parseReportPeriod(
      { from: "2026-01-01T12:34:56.000Z", to: "2026-01-02T23:00:00.000Z" },
      NOW,
    );
    expect(period.fromDate).toBe("2026-01-01");
    expect(period.toDate).toBe("2026-01-02");
    expect(period.days).toBe(2);
  });

  it("rejects from >= to", () => {
    expect(() => parseReportPeriod({ from: "2026-09-18", to: "2026-09-17" }, NOW)).toThrow(
      AdminReportPeriodError,
    );
  });

  it("rejects ranges longer than 366 days", () => {
    expect(() => parseReportPeriod({ from: "2025-01-01", to: "2026-09-18" }, NOW)).toThrow(
      /366 days/,
    );
  });

  it("rejects impossible calendar dates", () => {
    expect(() => parseReportPeriod({ from: "2026-02-31", to: "2026-03-01" }, NOW)).toThrow(
      /Invalid date/,
    );
  });
});

describe("getAdminReport", () => {
  it("returns zeros when the database has no matching rows", async () => {
    const report = await getAdminReport({ from: "2026-09-01", to: "2026-09-07" }, NOW);
    expect(report.clients.newUsers).toEqual({
      current: 0,
      previous: 0,
      delta: 0,
      deltaPercent: 0,
    });
    expect(report.invoices.revenue.current).toBe(0);
    expect(report.services.activeTotalAsOfEnd.current).toBe(0);
    expect(report.support.opened.current).toBe(0);
  });

  it("maps mocked table counts into period comparison without substituting placeholders", async () => {
    resultsByTag["clients.newUsers"] = { current: 4, previous: 2 };
    resultsByTag["clients.newOrganizations"] = { current: 1, previous: 0 };
    resultsByTag["clients.usersAsOfEnd"] = { current: 40, previous: 36 };
    resultsByTag["clients.organizationsAsOfEnd"] = { current: 12, previous: 11 };
    resultsByTag["services.vpsCreated"] = { current: 3, previous: 1 };
    resultsByTag["services.vpsActiveAsOfEnd"] = { current: 10, previous: 8 };
    resultsByTag["services.hostingCreated"] = { current: 2, previous: 2 };
    resultsByTag["services.hostingActiveAsOfEnd"] = { current: 5, previous: 4 };
    resultsByTag["services.platformCreated"] = { current: 1, previous: 0 };
    resultsByTag["services.platformActiveAsOfEnd"] = { current: 3, previous: 3 };
    resultsByTag["invoices.count"] = {
      current: 6,
      previous: 4,
      current_amount: 120.5,
      previous_amount: 80,
    };
    resultsByTag["invoices.revenue"] = { current: 250.25, previous: 200 };
    resultsByTag["invoices.transactionCount"] = { current: 5, previous: 5 };
    resultsByTag["support.opened"] = { current: 9, previous: 6 };
    resultsByTag["support.closed"] = { current: 7, previous: 8 };
    resultsByTag["support.resolved"] = { current: 4, previous: 3 };

    const report = await getAdminReport({ from: "2026-09-01", to: "2026-09-07" }, NOW);

    expect(report.clients.newUsers).toEqual({
      current: 4,
      previous: 2,
      delta: 2,
      deltaPercent: 100,
    });
    expect(report.clients.newOrganizations.deltaPercent).toBeNull();
    expect(report.services.activeTotalAsOfEnd).toEqual({
      current: 18,
      previous: 15,
      delta: 3,
      deltaPercent: 20,
    });
    expect(report.invoices.totalAmount).toEqual({
      current: 120.5,
      previous: 80,
      delta: 40.5,
      deltaPercent: 50.63,
    });
    expect(report.invoices.revenue.current).toBe(250.25);
    expect(report.support.closed.delta).toBe(-1);
  });

  it("queries existing tables with the half-open bounds and billing-stats cash filter", async () => {
    await getAdminReport({ from: "2026-09-01", to: "2026-09-07" }, NOW);

    const tags = dbCalls.map((call) => tagFromSql(call.text)).sort();
    expect(tags).toEqual(
      [
        "clients.newOrganizations",
        "clients.newUsers",
        "clients.organizationsAsOfEnd",
        "clients.usersAsOfEnd",
        "invoices.count",
        "invoices.revenue",
        "invoices.transactionCount",
        "services.hostingActiveAsOfEnd",
        "services.hostingCreated",
        "services.platformActiveAsOfEnd",
        "services.platformCreated",
        "services.vpsActiveAsOfEnd",
        "services.vpsCreated",
        "support.closed",
        "support.opened",
        "support.resolved",
      ].sort(),
    );

    const usersNew = dbCalls.find((call) => call.text.includes("-- report:clients.newUsers"));
    expect(usersNew?.text).toMatch(/FROM users/i);
    expect(usersNew?.text).toMatch(/role = 'user'/);

    const vpsActive = dbCalls.find((call) =>
      call.text.includes("-- report:services.vpsActiveAsOfEnd"),
    );
    expect(vpsActive?.text).toMatch(/FROM vps_instances/);
    expect(vpsActive?.text).toMatch(/deleted_at/);

    const hostingActive = dbCalls.find((call) =>
      call.text.includes("-- report:services.hostingActiveAsOfEnd"),
    );
    expect(hostingActive?.text).toMatch(/FROM hosting_subscriptions/);
    expect(hostingActive?.text).toMatch(/cancelled_at/);

    const revenue = dbCalls.find((call) => call.text.includes("-- report:invoices.revenue"));
    expect(revenue?.text).toContain("FROM payment_transactions");
    expect(revenue?.text).toContain(externalCashReceiptSql());
    expect(revenue?.text).toContain("payment_method != 'manual_adjustment'");

    const invoices = dbCalls.find((call) => call.text.includes("-- report:invoices.count"));
    expect(invoices?.text).toContain("FROM billing_invoices");

    const closed = dbCalls.find((call) => call.text.includes("-- report:support.closed"));
    expect(closed?.text).toContain("closed_at");

    const asOfTags = new Set([
      "clients.usersAsOfEnd",
      "clients.organizationsAsOfEnd",
      "services.vpsActiveAsOfEnd",
      "services.hostingActiveAsOfEnd",
      "services.platformActiveAsOfEnd",
    ]);

    for (const call of dbCalls) {
      const placeholders = [...call.text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
      const maxN = placeholders.length ? Math.max(...placeholders) : 0;
      expect(call.params).toHaveLength(maxN);
      expect(call.params?.[0]).toEqual(new Date("2026-09-01T00:00:00.000Z"));
      expect(call.params?.[1]).toEqual(new Date("2026-09-08T00:00:00.000Z"));

      const tag = tagFromSql(call.text);
      if (tag && asOfTags.has(tag)) {
        expect(call.params).toHaveLength(2);
      } else {
        expect(call.params).toHaveLength(4);
        expect(call.params?.[2]).toEqual(new Date("2026-08-25T00:00:00.000Z"));
        expect(call.params?.[3]).toEqual(new Date("2026-09-01T00:00:00.000Z"));
      }
    }
  });

  it("does not query the database when the range is invalid", async () => {
    await expect(
      getAdminReport({ from: "2026-09-18", to: "2026-09-01" }, NOW),
    ).rejects.toBeInstanceOf(AdminReportPeriodError);
    expect(dbCalls).toHaveLength(0);
  });
});
