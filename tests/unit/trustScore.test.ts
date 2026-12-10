import { describe, expect, it } from "vitest";
import {
  TRUST_SCORE_THRESHOLDS,
  TRUST_SCORE_WEIGHTS,
  accountAgeDays,
  computeTrustScore,
} from "../../api/lib/trustScore.js";

describe("TRUST_SCORE_WEIGHTS", () => {
  it("sums to 100", () => {
    const total =
      TRUST_SCORE_WEIGHTS.activeServices +
      TRUST_SCORE_WEIGHTS.revenueToDate +
      TRUST_SCORE_WEIGHTS.accountAge +
      TRUST_SCORE_WEIGHTS.recentTicketLoad;
    expect(total).toBe(100);
  });
});

describe("accountAgeDays", () => {
  it("returns whole days between createdAt and now", () => {
    const created = new Date("2025-01-01T00:00:00.000Z");
    const now = new Date("2025-01-11T12:00:00.000Z");
    expect(accountAgeDays(created, now)).toBe(10);
  });

  it("floors future createdAt at 0", () => {
    const created = new Date("2026-01-01T00:00:00.000Z");
    const now = new Date("2025-01-01T00:00:00.000Z");
    expect(accountAgeDays(created, now)).toBe(0);
  });

  it("returns 0 for missing or invalid dates", () => {
    expect(accountAgeDays(null, new Date())).toBe(0);
    expect(accountAgeDays("not-a-date", new Date())).toBe(0);
  });
});

describe("computeTrustScore", () => {
  it("scores a fully established account at 100", () => {
    const result = computeTrustScore({
      activeServicesCount: TRUST_SCORE_THRESHOLDS.activeServicesFullAt,
      revenueToDate: TRUST_SCORE_THRESHOLDS.revenueToDateFullAt,
      accountAgeDays: TRUST_SCORE_THRESHOLDS.accountAgeDaysFullAt,
      recentTicketCount: 0,
    });
    expect(result.score).toBe(100);
    expect(result.components.activeServices.points).toBe(
      TRUST_SCORE_WEIGHTS.activeServices,
    );
    expect(result.components.revenueToDate.points).toBe(
      TRUST_SCORE_WEIGHTS.revenueToDate,
    );
    expect(result.components.accountAge.points).toBe(
      TRUST_SCORE_WEIGHTS.accountAge,
    );
    expect(result.components.recentTicketLoad.points).toBe(
      TRUST_SCORE_WEIGHTS.recentTicketLoad,
    );
  });

  it("caps over-threshold inputs at 100", () => {
    const result = computeTrustScore({
      activeServicesCount: 50,
      revenueToDate: 10_000,
      accountAgeDays: 2_000,
      recentTicketCount: 0,
    });
    expect(result.score).toBe(100);
  });

  it("gives a brand-new empty account only the zero-ticket weight", () => {
    const result = computeTrustScore({
      activeServicesCount: 0,
      revenueToDate: 0,
      accountAgeDays: 0,
      recentTicketCount: 0,
    });
    expect(result.score).toBe(TRUST_SCORE_WEIGHTS.recentTicketLoad);
    expect(result.components.activeServices.points).toBe(0);
    expect(result.components.revenueToDate.points).toBe(0);
    expect(result.components.accountAge.points).toBe(0);
    expect(result.components.recentTicketLoad.points).toBe(
      TRUST_SCORE_WEIGHTS.recentTicketLoad,
    );
  });

  it("zeroes the ticket component at the load threshold", () => {
    const result = computeTrustScore({
      activeServicesCount: 0,
      revenueToDate: 0,
      accountAgeDays: 0,
      recentTicketCount: TRUST_SCORE_THRESHOLDS.recentTicketsZeroAt,
    });
    expect(result.score).toBe(0);
    expect(result.components.recentTicketLoad.points).toBe(0);
  });

  it("keeps ticket points at 0 above the load threshold", () => {
    const result = computeTrustScore({
      activeServicesCount: 0,
      revenueToDate: 0,
      accountAgeDays: 0,
      recentTicketCount: TRUST_SCORE_THRESHOLDS.recentTicketsZeroAt + 5,
    });
    expect(result.score).toBe(0);
    expect(result.components.recentTicketLoad.points).toBe(0);
  });

  it("interpolates midpoints linearly", () => {
    const result = computeTrustScore({
      activeServicesCount: TRUST_SCORE_THRESHOLDS.activeServicesFullAt / 2,
      revenueToDate: TRUST_SCORE_THRESHOLDS.revenueToDateFullAt / 2,
      accountAgeDays: TRUST_SCORE_THRESHOLDS.accountAgeDaysFullAt / 2,
      recentTicketCount: TRUST_SCORE_THRESHOLDS.recentTicketsZeroAt / 2,
    });
    expect(result.components.activeServices.points).toBe(
      TRUST_SCORE_WEIGHTS.activeServices / 2,
    );
    expect(result.components.revenueToDate.points).toBe(
      TRUST_SCORE_WEIGHTS.revenueToDate / 2,
    );
    expect(result.components.accountAge.points).toBe(
      TRUST_SCORE_WEIGHTS.accountAge / 2,
    );
    expect(result.components.recentTicketLoad.points).toBe(
      TRUST_SCORE_WEIGHTS.recentTicketLoad / 2,
    );
    expect(result.score).toBe(50);
  });

  it("treats negative, NaN, and non-numeric inputs as 0", () => {
    const result = computeTrustScore({
      activeServicesCount: -3,
      revenueToDate: Number.NaN,
      accountAgeDays: Number.POSITIVE_INFINITY,
      recentTicketCount: "nope" as unknown as number,
    });
    expect(result.inputs).toEqual({
      activeServicesCount: 0,
      revenueToDate: 0,
      accountAgeDays: 0,
      recentTicketCount: 0,
    });
    expect(result.score).toBe(TRUST_SCORE_WEIGHTS.recentTicketLoad);
  });

  it("returns an integer score between 0 and 100", () => {
    const result = computeTrustScore({
      activeServicesCount: 1,
      revenueToDate: 33.33,
      accountAgeDays: 40,
      recentTicketCount: 3,
    });
    expect(Number.isInteger(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it("echoes the four raw inputs on the result", () => {
    const result = computeTrustScore({
      activeServicesCount: 2,
      revenueToDate: 80.5,
      accountAgeDays: 12,
      recentTicketCount: 1,
    });
    expect(result.inputs.activeServicesCount).toBe(2);
    expect(result.inputs.revenueToDate).toBe(80.5);
    expect(result.inputs.accountAgeDays).toBe(12);
    expect(result.inputs.recentTicketCount).toBe(1);
  });
});
