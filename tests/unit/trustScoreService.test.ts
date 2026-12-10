/**
 * Org-scoped input gathering for the Client 360 trust score.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock("../../api/lib/database.js", () => ({
  query: mockedQuery,
  transaction: vi.fn(),
}));

import { getUserTrustScore } from "../../api/services/trustScoreService.js";
import { SPEND_PAYMENT_METHODS } from "../../api/lib/spendAccounting.js";
import { TRUST_SCORE_WEIGHTS } from "../../api/lib/trustScore.js";

const queryMock = mockedQuery as Mock;

describe("getUserTrustScore", () => {
  beforeEach(() => {
    queryMock.mockReset();
  });

  it("returns null when the user does not exist", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });
    await expect(getUserTrustScore("missing-user")).resolves.toBeNull();
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it("sums org-scoped VPS, hosting, and App Platform counts without inventing data", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    queryMock
      .mockResolvedValueOnce({
        rows: [{ id: "user-1", created_at: "2025-01-01T00:00:00.000Z" }],
      })
      .mockResolvedValueOnce({ rows: [{ n: 2 }] })
      .mockResolvedValueOnce({ rows: [{ n: 1 }] })
      .mockResolvedValueOnce({ rows: [{ n: 1 }] })
      .mockResolvedValueOnce({ rows: [{ total: "250.00" }] })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] });

    const result = await getUserTrustScore("user-1", now);

    expect(result).not.toBeNull();
    expect(result?.userId).toBe("user-1");
    expect(result?.inputs.activeServicesCount).toBe(4);
    expect(result?.inputs.revenueToDate).toBe(250);
    expect(result?.inputs.accountAgeDays).toBe(365);
    expect(result?.inputs.recentTicketCount).toBe(0);
    expect(result?.score).toBeGreaterThan(0);
    expect(result?.score).toBeLessThanOrEqual(100);

    const spendCall = queryMock.mock.calls[4];
    expect(spendCall[1][0]).toBe("user-1");
    expect(spendCall[1][1]).toEqual([...SPEND_PAYMENT_METHODS]);
    expect(String(spendCall[0])).toContain("payment_transactions");
    expect(String(queryMock.mock.calls[3][0])).toContain("platform_servers");
    expect(String(queryMock.mock.calls[1][0])).toContain("platform_included");
  });

  it("scores a zero-history account using only the ticket-load weight", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    queryMock
      .mockResolvedValueOnce({
        rows: [{ id: "user-2", created_at: now.toISOString() }],
      })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] })
      .mockResolvedValueOnce({ rows: [{ total: "0" }] })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] });

    const result = await getUserTrustScore("user-2", now);
    expect(result?.score).toBe(TRUST_SCORE_WEIGHTS.recentTicketLoad);
    expect(result?.inputs).toEqual({
      activeServicesCount: 0,
      revenueToDate: 0,
      accountAgeDays: 0,
      recentTicketCount: 0,
    });
  });
});
