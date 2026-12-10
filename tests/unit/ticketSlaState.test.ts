/**
 * Unit tests for the frontend ticket SLA presentation helper.
 *
 * `getSlaState` is a pure function (no DOM, no React rendering), so it runs in
 * the default Node environment.
 *
 * These pin the reported bug: a resolved/closed ticket used to keep rendering
 * "SLA Overdue" forever. Three separate implementations existed — the correct
 * `isSlaBreached`, a hand-rolled one in TicketDetailHeader with no terminal
 * check at all, and one in TicketInfoSidebar keyed off `resolved_at` alone
 * (which failed for closed tickets, whose `resolved_at` is null). `getSlaState`
 * is now the only implementation.
 */
import { describe, expect, it } from "vitest";

import {
  ACTIVE_TICKET_STATUSES,
  getSlaState,
  isSlaBreached,
  isTerminalTicketStatus,
  matchesStatusFilter,
  TICKET_STATUS_FILTER_OPTIONS,
} from "@/components/support/shared/constants";
import type { TicketStatus } from "@/types/support";

const HOUR = 3_600_000;
const past = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const future = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

const ADMIN = { isAdmin: true };
const ALL_STATUSES: TicketStatus[] = [
  "open",
  "in_progress",
  "resolved",
  "closed",
];

describe("getSlaState — SLA is admin-only", () => {
  it("returns none for a customer even when the ticket is overdue", () => {
    const state = getSlaState(
      { due_by: past(10), status: "open" },
      { isAdmin: false },
    );
    expect(state.kind).toBe("none");
    expect(state.label).toBe("");
  });

  it("returns none when isAdmin is not supplied at all", () => {
    // The customer views render TicketDetailHeader without an isAdmin prop.
    expect(getSlaState({ due_by: past(10), status: "open" }).kind).toBe("none");
  });

  it("returns none when the ticket has no SLA target", () => {
    expect(getSlaState({ due_by: null, status: "open" }, ADMIN).kind).toBe(
      "none",
    );
  });

  it("returns none for an unparseable due date rather than throwing", () => {
    expect(getSlaState({ due_by: "not-a-date", status: "open" }, ADMIN).kind).toBe(
      "none",
    );
  });
});

describe("getSlaState — active tickets still report breaches", () => {
  it("reports breached for an overdue open ticket", () => {
    const state = getSlaState({ due_by: past(5), status: "open" }, ADMIN);
    expect(state.kind).toBe("breached");
    expect(state.label).toBe("SLA overdue by 5h");
  });

  it("reports breached for an overdue in_progress ticket", () => {
    expect(
      getSlaState({ due_by: past(5), status: "in_progress" }, ADMIN).kind,
    ).toBe("breached");
  });

  it("reports due for a ticket still inside its window", () => {
    const state = getSlaState({ due_by: future(6), status: "open" }, ADMIN);
    expect(state.kind).toBe("due");
    expect(state.label).toBe("SLA due in 6h");
  });
});

describe("getSlaState — completed tickets never report a breach", () => {
  it("never returns breached for ANY terminal status, however overdue", () => {
    // This is the reported bug in one assertion.
    for (const status of ["resolved", "closed"] as TicketStatus[]) {
      const state = getSlaState(
        { due_by: past(500), status, resolved_at: past(400) },
        ADMIN,
      );
      expect(state.kind).not.toBe("breached");
    }
  });

  it("reports met when resolved before the target", () => {
    const state = getSlaState(
      { due_by: future(2), status: "resolved", resolved_at: past(1) },
      ADMIN,
    );
    expect(state.kind).toBe("met");
    expect(state.label).toBe("SLA met");
  });

  it("reports late (not breached) when resolved after the target", () => {
    const state = getSlaState(
      { due_by: past(10), status: "resolved", resolved_at: past(5) },
      ADMIN,
    );
    expect(state.kind).toBe("late");
    expect(state.label).toBe("Closed 5h late");
  });

  it("judges a closed ticket by closed_at when resolved_at is null", () => {
    // The old sidebar check was `!resolved_at && due_by < now`, so a ticket
    // closed directly from open (resolved_at null) always looked breached.
    const state = getSlaState(
      { due_by: future(4), status: "closed", resolved_at: null, closed_at: past(1) },
      ADMIN,
    );
    expect(state.kind).toBe("met");
  });

  it("falls back to a neutral label for legacy rows with no completion stamp", () => {
    const state = getSlaState(
      { due_by: past(100), status: "closed", resolved_at: null, closed_at: null },
      ADMIN,
    );
    expect(state.kind).toBe("met");
    expect(state.label).toBe("SLA closed");
  });
});

describe("isSlaBreached stays consistent with getSlaState", () => {
  it("agrees on every status for an overdue ticket", () => {
    for (const status of ALL_STATUSES) {
      const ticket = { due_by: past(3), status };
      const breachedByState = getSlaState(ticket, ADMIN).kind === "breached";
      expect(isSlaBreached(ticket)).toBe(breachedByState);
    }
  });
});

describe("status filter vocabulary", () => {
  it("resolves 'active' to open + in_progress", () => {
    expect([...ACTIVE_TICKET_STATUSES]).toEqual(["open", "in_progress"]);
    expect(matchesStatusFilter("open", "active")).toBe(true);
    expect(matchesStatusFilter("in_progress", "active")).toBe(true);
    expect(matchesStatusFilter("resolved", "active")).toBe(false);
    expect(matchesStatusFilter("closed", "active")).toBe(false);
  });

  it("matches every status under 'all'", () => {
    for (const status of ALL_STATUSES) {
      expect(matchesStatusFilter(status, "all")).toBe(true);
    }
  });

  it("partitions every status between active and terminal", () => {
    for (const status of ALL_STATUSES) {
      expect(
        matchesStatusFilter(status, "active") === isTerminalTicketStatus(status),
      ).toBe(false);
    }
  });

  it("offers active first, then all, then each concrete status", () => {
    expect(TICKET_STATUS_FILTER_OPTIONS.map((o) => o.value)).toEqual([
      "active",
      "all",
      ...ALL_STATUSES,
    ]);
  });
});
