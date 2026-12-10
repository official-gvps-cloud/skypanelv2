/**
 * Guest ticket email-link return must work without a session.
 * Token is the secret (same idea as org invitations).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock("../../api/lib/database.js", () => ({
  query: mockedQuery,
  transaction: async (fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: mockedQuery }),
}));

vi.mock("../../api/services/activityLogger.js", () => ({
  logActivity: vi.fn(),
}));

vi.mock("../../api/services/ticketNotificationService.js", () => ({
  ticketNotificationService: { start: vi.fn(), on: vi.fn(), off: vi.fn() },
}));

vi.mock("../../api/services/roles.js", () => ({
  RoleService: {
    checkPermission: vi.fn(async () => true),
  },
}));

vi.mock("../../api/middleware/rateLimiting.js", () => {
  const passthrough = (_req: unknown, _res: unknown, next: () => void) => next();
  return {
    createCustomRateLimiter: () => passthrough,
  };
});

vi.mock("../../api/middleware/auth.js", () => ({
  authenticateToken: (_req: unknown, res: any) =>
    res.status(401).json({ error: "Access token required" }),
  requireOrganization: (_req: unknown, res: any) =>
    res.status(401).json({ error: "Organization required" }),
}));

vi.mock("../../api/middleware/sseAuth.js", () => ({
  authenticateSSE: vi.fn(),
}));

vi.mock("../../api/lib/clientBaseUrl.js", () => ({
  resolveClientBaseUrl: () => "https://panel.example.com",
}));

import supportRoutes from "../../api/routes/support.js";

const TOKEN = "a".repeat(64);
const ticketRow = {
  id: "11111111-1111-4111-8111-111111111111",
  subject: "Disk full",
  message: "Please help",
  status: "open",
  priority: "medium",
  category: "technical",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  closed_at: null,
  created_by: "user-1",
  organization_id: "org-1",
  guest_access_token: TOKEN,
  department_name: "Technical",
  csat_score: null,
  csat_comment: null,
  csat_submitted_at: null,
};

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/support", supportRoutes);
  return app;
}

describe("guest ticket public routes", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  it("GET /api/support/guest/:token works without auth and strips the secret", async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("guest_access_token")) {
        return { rows: [ticketRow] };
      }
      if (sql.includes("FROM support_ticket_replies")) {
        return {
          rows: [
            {
              id: "r1",
              ticket_id: ticketRow.id,
              message: "We are looking",
              created_at: "2026-01-01T01:00:00.000Z",
              is_staff_reply: true,
              is_internal: false,
              sender_name: "Ada",
            },
            {
              id: "r2",
              ticket_id: ticketRow.id,
              message: "internal only",
              created_at: "2026-01-01T01:05:00.000Z",
              is_staff_reply: true,
              is_internal: true,
              sender_name: "Ada",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get(`/api/support/guest/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body.ticket.id).toBe(ticketRow.id);
    expect(res.body.ticket.guest_access_token).toBeUndefined();
    expect(res.body.replies).toHaveLength(1);
    expect(res.body.replies[0].message).toBe("We are looking");
  });

  it("rejects a malformed token without hitting the database", async () => {
    const res = await request(makeApp()).get("/api/support/guest/not-a-token");
    expect(res.status).toBe(404);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("POST /api/support/guest/:token/replies does not require a session", async () => {
    mockedQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes("guest_access_token") && sql.includes("SELECT")) {
        return { rows: [ticketRow] };
      }
      if (sql.includes("INSERT INTO support_ticket_replies")) {
        return {
          rows: [
            {
              id: "r-new",
              ticket_id: ticketRow.id,
              message: params?.[2],
              created_at: "2026-01-01T02:00:00.000Z",
              is_staff_reply: false,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(makeApp())
      .post(`/api/support/guest/${TOKEN}/replies`)
      .send({ message: "Still broken" });
    expect(res.status).toBe(201);
    expect(res.body.reply.sender_type).toBe("user");
    expect(res.body.reply.message).toBe("Still broken");
  });
});
