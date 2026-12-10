import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock("../../api/lib/database.js", () => ({
  query: mockedQuery,
}));

vi.mock("../../api/lib/clientBaseUrl.js", () => ({
  resolveClientBaseUrl: () => "https://panel.example.com",
}));

import {
  appendGuestReturnLink,
  buildGuestTicketUrl,
  canMarkReplyPrivate,
  checkCsatEligibility,
  computeAvgFirstResponseSeconds,
  formatAvgResponseTime,
  generateGuestTicketToken,
  guestTicketTokensMatch,
  hashGuestTicketToken,
  isClosedForCsat,
  isGuestTicketTokenFormat,
  mapAvgFirstResponseRow,
  parseCsatComment,
  parseCsatScore,
  sanitizeGuestReplies,
  sanitizeGuestTicket,
  slugifyDepartment,
  stripGuestAccessSecret,
  createDepartment,
  listDepartments,
  markReplyPrivate,
} from "../../api/services/supportDeskService.js";

describe("guest ticket tokens", () => {
  it("generates a 64-hex token", () => {
    const token = generateGuestTicketToken();
    expect(isGuestTicketTokenFormat(token)).toBe(true);
    expect(token).toHaveLength(64);
  });

  it("rejects malformed tokens", () => {
    expect(isGuestTicketTokenFormat("short")).toBe(false);
    expect(isGuestTicketTokenFormat("g".repeat(64))).toBe(false);
    expect(isGuestTicketTokenFormat(null)).toBe(false);
  });

  it("hashes deterministically", () => {
    const token = "a".repeat(64);
    expect(hashGuestTicketToken(token)).toBe(hashGuestTicketToken(token));
    expect(hashGuestTicketToken(token)).toHaveLength(64);
    expect(hashGuestTicketToken(token)).not.toBe(token);
  });

  it("compares stored tokens in constant time", () => {
    const token = generateGuestTicketToken();
    expect(guestTicketTokensMatch(token, token)).toBe(true);
    expect(guestTicketTokensMatch(token, "b".repeat(64))).toBe(false);
    expect(guestTicketTokensMatch(token, null)).toBe(false);
    expect(guestTicketTokensMatch("ab", "abc")).toBe(false);
  });

  it("builds the email-return URL from CLIENT_URL", () => {
    const token = "ab".repeat(32);
    expect(buildGuestTicketUrl(token)).toBe(
      `https://panel.example.com/support/guest/${token}`,
    );
  });

  it("appends the guest link once", () => {
    const url = "https://panel.example.com/support/guest/abc";
    const once = appendGuestReturnLink("Staff replied.", url);
    expect(once).toContain(url);
    expect(appendGuestReturnLink(once, url)).toBe(once);
  });
});

describe("stripGuestAccessSecret + sanitizeGuestTicket", () => {
  it("never echoes the capability secret", () => {
    const row = {
      id: "t1",
      subject: "Help",
      message: "Disk full",
      status: "open",
      priority: "medium",
      category: "technical",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      guest_access_token: "aa".repeat(32),
      department_name: "Technical",
    };
    const stripped = stripGuestAccessSecret(row);
    expect(stripped).not.toHaveProperty("guest_access_token");
    const withUrl = stripGuestAccessSecret(row, { includeUrl: true });
    expect(withUrl).not.toHaveProperty("guest_access_token");
    expect((withUrl as { guest_access_url?: string }).guest_access_url).toContain(
      "/support/guest/",
    );
    const guest = sanitizeGuestTicket(row);
    expect(guest).not.toHaveProperty("guest_access_token");
    expect(guest.department_name).toBe("Technical");
  });

  it("drops internal replies from the guest thread", () => {
    const replies = sanitizeGuestReplies([
      {
        id: "r1",
        ticket_id: "t1",
        message: "visible",
        created_at: "2026-01-01T00:00:00.000Z",
        is_staff_reply: true,
        is_internal: false,
      },
      {
        id: "r2",
        ticket_id: "t1",
        message: "secret",
        created_at: "2026-01-01T00:01:00.000Z",
        is_staff_reply: true,
        is_internal: true,
      },
    ]);
    expect(replies).toHaveLength(1);
    expect(replies[0].message).toBe("visible");
    expect(replies[0].sender_type).toBe("admin");
  });
});

describe("CSAT", () => {
  it("parses integer scores 1–5", () => {
    expect(parseCsatScore(1)).toBe(1);
    expect(parseCsatScore("5")).toBe(5);
    expect(parseCsatScore(0)).toBeNull();
    expect(parseCsatScore(3.5)).toBeNull();
    expect(parseCsatScore("nope")).toBeNull();
  });

  it("trims and caps comments", () => {
    expect(parseCsatComment("  thanks  ")).toBe("thanks");
    expect(parseCsatComment("")).toBeNull();
    expect(parseCsatComment("x".repeat(2500))?.length).toBe(2000);
  });

  it("allows CSAT only on a closed, unrated ticket", () => {
    expect(checkCsatEligibility({ status: "closed" })).toEqual({ ok: true });
    expect(checkCsatEligibility({ status: "resolved" }).ok).toBe(false);
    expect(checkCsatEligibility({ status: "open" }).ok).toBe(false);
    expect(
      checkCsatEligibility({
        status: "closed",
        csat_submitted_at: "2026-01-02T00:00:00.000Z",
      }).status,
    ).toBe(409);
    expect(isClosedForCsat("closed")).toBe(true);
    expect(isClosedForCsat("resolved")).toBe(false);
  });
});

describe("avg first-response metric", () => {
  it("averages first_responded_at - created_at in seconds", () => {
    const metric = computeAvgFirstResponseSeconds([
      {
        created_at: "2026-01-01T00:00:00.000Z",
        first_responded_at: "2026-01-01T01:00:00.000Z",
      },
      {
        created_at: "2026-01-01T00:00:00.000Z",
        first_responded_at: "2026-01-01T03:00:00.000Z",
      },
      { created_at: "2026-01-01T00:00:00.000Z", first_responded_at: null },
    ]);
    expect(metric.avg_first_response_sample).toBe(2);
    expect(metric.avg_first_response_seconds).toBe(2 * 3600);
    expect(metric.avg_first_response_label).toBe("2h");
  });

  it("returns an empty metric when nobody has responded", () => {
    const metric = computeAvgFirstResponseSeconds([
      { created_at: "2026-01-01T00:00:00.000Z", first_responded_at: null },
    ]);
    expect(metric.avg_first_response_seconds).toBeNull();
    expect(metric.avg_first_response_sample).toBe(0);
    expect(metric.avg_first_response_label).toBeNull();
  });

  it("maps a SQL AVG/COUNT row", () => {
    const mapped = mapAvgFirstResponseRow({ avg_seconds: "90.4", sample: "3" });
    expect(mapped.avg_first_response_sample).toBe(3);
    expect(mapped.avg_first_response_seconds).toBeCloseTo(90.4);
    expect(mapped.avg_first_response_label).toBe("1m 30s");
  });

  it("formats compact labels", () => {
    expect(formatAvgResponseTime(12)).toBe("12s");
    expect(formatAvgResponseTime(60)).toBe("1m");
    expect(formatAvgResponseTime(3600)).toBe("1h");
    expect(formatAvgResponseTime(90 * 60)).toBe("1h 30m");
    expect(formatAvgResponseTime(3 * 86400)).toBe("3d");
    expect(formatAvgResponseTime(null)).toBeNull();
  });
});

describe("departments", () => {
  it("slugifies names", () => {
    expect(slugifyDepartment("Billing & Payments")).toBe("billing-payments");
    expect(slugifyDepartment("  Technical  ")).toBe("technical");
    expect(slugifyDepartment("!!!")).toBe("department");
  });

  it("lists departments with ticket counts", async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "d1",
          slug: "billing",
          name: "Billing",
          description: null,
          is_active: true,
          display_order: 10,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
          ticket_count: 4,
        },
      ],
    });
    const departments = await listDepartments({ includeInactive: true });
    expect(departments).toHaveLength(1);
    expect(departments[0].slug).toBe("billing");
    expect(departments[0].ticket_count).toBe(4);
    expect(mockedQuery.mock.calls[0][1]).toEqual([true]);
  });

  it("creates a department and maps a unique-slug conflict to 409", async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ next: 50 }] });
    mockedQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "d2",
          slug: "sales",
          name: "Sales",
          description: null,
          is_active: true,
          display_order: 50,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    const created = await createDepartment({ name: "Sales" });
    expect(created.slug).toBe("sales");
    expect(created.display_order).toBe(50);

    mockedQuery.mockRejectedValueOnce({ code: "23505" });
    await expect(
      createDepartment({ name: "Sales", display_order: 10 }),
    ).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe("mark reply private", () => {
  it("refuses already-private messages", () => {
    expect(canMarkReplyPrivate({ is_internal: true }).ok).toBe(false);
    expect(canMarkReplyPrivate({ is_internal: false }).ok).toBe(true);
    expect(canMarkReplyPrivate(null).status).toBe(404);
  });

  it("updates a public reply to internal", async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "r1",
          ticket_id: "t1",
          message: "oops",
          is_staff_reply: true,
          is_internal: true,
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    const row = await markReplyPrivate("t1", "r1");
    expect(row.is_internal).toBe(true);
    expect(mockedQuery.mock.calls[0][1]).toEqual(["r1", "t1"]);
  });

  it("returns 409 when the row is already private", async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "r1", is_internal: true }] });
    await expect(markReplyPrivate("t1", "r1")).rejects.toMatchObject({
      status: 409,
    });
  });
});

beforeEach(() => {
  mockedQuery.mockReset();
});
