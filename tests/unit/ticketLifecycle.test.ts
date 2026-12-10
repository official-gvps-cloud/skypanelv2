/**
 * Unit tests for the shared ticket lifecycle rules.
 *
 * These pin the behaviour that was broken before `api/lib/ticketLifecycle.ts`
 * existed: completed tickets kept a live SLA clock because `resolved_at` was
 * only ever stamped by the admin route for the 'resolved' status, `closed_at`
 * did not exist, and reopening never reset the target. The module is pure (it
 * builds SQL fragments rather than executing them), so no DB mocking is needed.
 */
import { describe, expect, it } from "vitest";

import {
  ALLOWED_TICKET_STATUS_TRANSITIONS,
  allowedTransitionsFrom,
  buildStatusTransitionSql,
  computeTicketDueBy,
  isAllowedTransition,
  isTerminalStatus,
  shouldRecomputeDueBy,
  SLA_HOURS_BY_PRIORITY,
  type SupportTicketStatus,
} from "../../api/lib/ticketLifecycle.js";

describe("isTerminalStatus", () => {
  it("treats resolved and closed as terminal", () => {
    expect(isTerminalStatus("resolved")).toBe(true);
    expect(isTerminalStatus("closed")).toBe(true);
  });

  it("treats open and in_progress as active", () => {
    expect(isTerminalStatus("open")).toBe(false);
    expect(isTerminalStatus("in_progress")).toBe(false);
  });

  it("is safe on null/undefined", () => {
    expect(isTerminalStatus(null)).toBe(false);
    expect(isTerminalStatus(undefined)).toBe(false);
  });
});

describe("computeTicketDueBy", () => {
  it("maps each priority to its SLA window", () => {
    for (const [priority, hours] of Object.entries(SLA_HOURS_BY_PRIORITY)) {
      const due = new Date(computeTicketDueBy(priority)).getTime();
      const expected = Date.now() + hours * 3_600_000;
      // Allow a second of drift for test execution time.
      expect(Math.abs(due - expected)).toBeLessThan(1000);
    }
  });

  it("falls back to the medium window for an unknown priority", () => {
    const due = new Date(computeTicketDueBy("nonsense")).getTime();
    const expected = Date.now() + SLA_HOURS_BY_PRIORITY.medium * 3_600_000;
    expect(Math.abs(due - expected)).toBeLessThan(1000);
  });

  it("always returns a future timestamp", () => {
    expect(new Date(computeTicketDueBy("urgent")).getTime()).toBeGreaterThan(
      Date.now(),
    );
  });
});

describe("status transition table", () => {
  it("treats an unchanged status as a valid no-op", () => {
    for (const status of Object.keys(
      ALLOWED_TICKET_STATUS_TRANSITIONS,
    ) as SupportTicketStatus[]) {
      expect(isAllowedTransition(status, status)).toBe(true);
    }
  });

  it("allows closed -> in_progress (previously blocked while resolved allowed it)", () => {
    expect(isAllowedTransition("closed", "in_progress")).toBe(true);
    expect(isAllowedTransition("resolved", "in_progress")).toBe(true);
  });

  it("allows every terminal status to return to an active one", () => {
    expect(isAllowedTransition("closed", "open")).toBe(true);
    expect(isAllowedTransition("resolved", "open")).toBe(true);
  });

  it("reports the allowed set for an error message", () => {
    expect(allowedTransitionsFrom("open")).toEqual([
      "in_progress",
      "resolved",
      "closed",
    ]);
  });
});

describe("buildStatusTransitionSql", () => {
  it("stamps resolved_at and clears closed_at when resolving", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "resolved",
      currentStatus: "open",
      priority: "medium",
    });
    expect(t.setSql).toContain("resolved_at = COALESCE(resolved_at, NOW())");
    expect(t.setSql).toContain("closed_at = NULL");
    expect(t.params).toEqual(["resolved"]);
  });

  it("stamps closed_at when closing", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "closed",
      currentStatus: "open",
      priority: "medium",
    });
    expect(t.setSql).toContain("closed_at = COALESCE(closed_at, NOW())");
    expect(t.params).toEqual(["closed"]);
  });

  it("preserves resolved_at when a resolved ticket is then closed", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "closed",
      currentStatus: "resolved",
      priority: "medium",
    });
    expect(t.setSql).toContain("closed_at = COALESCE(closed_at, NOW())");
    // The resolution time is history and must not be wiped by closing.
    expect(t.setSql).not.toContain("resolved_at = NULL");
  });

  it("clears both stamps, records the reopen, and issues a fresh due_by", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "open",
      currentStatus: "closed",
      priority: "urgent",
    });
    expect(t.setSql).toContain("resolved_at = NULL");
    expect(t.setSql).toContain("closed_at = NULL");
    expect(t.setSql).toContain("reopened_at = NOW()");
    expect(t.setSql).toContain("reopen_count = reopen_count + 1");

    const dueBy = t.params[1] as string;
    const due = new Date(dueBy).getTime();
    expect(due).toBeGreaterThan(Date.now());
    // Recomputed from the ticket's CURRENT priority, not the original target.
    const expected = Date.now() + SLA_HOURS_BY_PRIORITY.urgent * 3_600_000;
    expect(Math.abs(due - expected)).toBeLessThan(1000);
  });

  it("reopens into in_progress the same way as into open", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "in_progress",
      currentStatus: "resolved",
      priority: "low",
    });
    expect(t.setSql).toContain("reopen_count = reopen_count + 1");
    expect(t.setSql).toContain("due_by = $2::timestamptz");
  });

  it("does not treat an active -> active move as a reopen", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "in_progress",
      currentStatus: "open",
      priority: "medium",
    });
    expect(t.setSql).not.toContain("reopen_count");
    expect(t.setSql).not.toContain("due_by");
    expect(t.params).toEqual(["in_progress"]);
  });

  it("always bumps updated_at", () => {
    for (const nextStatus of [
      "open",
      "in_progress",
      "resolved",
      "closed",
    ] as SupportTicketStatus[]) {
      const t = buildStatusTransitionSql({
        nextStatus,
        currentStatus: "open",
        priority: "medium",
      });
      expect(t.setSql).toContain("updated_at = NOW()");
    }
  });

  it("allocates placeholders from the given start and reports the next free one", () => {
    const t = buildStatusTransitionSql({
      nextStatus: "closed",
      currentStatus: "open",
      priority: "medium",
      placeholderStart: 5,
    });
    expect(t.setSql).toContain("status = $5");
    expect(t.nextPlaceholder).toBe(6);
  });

  it("never reuses a placeholder (guards against Postgres 42P08)", () => {
    // The old inline SQL bound $1 to both a varchar assignment and a text
    // comparison, which Postgres rejects with "inconsistent types deduced".
    const t = buildStatusTransitionSql({
      nextStatus: "open",
      currentStatus: "closed",
      priority: "high",
    });
    const used = t.setSql.match(/\$\d+/g) ?? [];
    expect(new Set(used).size).toBe(used.length);
    expect(used.length).toBe(t.params.length);
  });
});

describe("shouldRecomputeDueBy", () => {
  it("recomputes when priority changes on an active ticket", () => {
    expect(shouldRecomputeDueBy("low", "urgent", "open")).toBe(true);
    expect(shouldRecomputeDueBy("low", "urgent", "in_progress")).toBe(true);
  });

  it("does not recompute when the priority is unchanged", () => {
    expect(shouldRecomputeDueBy("high", "high", "open")).toBe(false);
  });

  it("does not restart the clock on a completed ticket", () => {
    expect(shouldRecomputeDueBy("low", "urgent", "resolved")).toBe(false);
    expect(shouldRecomputeDueBy("low", "urgent", "closed")).toBe(false);
  });

  it("ignores a missing new priority", () => {
    expect(shouldRecomputeDueBy("low", undefined, "open")).toBe(false);
  });
});
