import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const { mockedQuery, mockedTransaction, mockedCheckPermission } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
  mockedCheckPermission: vi.fn(),
}));

vi.mock("../../api/config/index.js", () => ({
  config: {},
}));

vi.mock("../../api/lib/crypto.js", () => ({
  encryptSecret: vi.fn(async (value: string) => value),
}));

vi.mock("../../api/lib/database.js", () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

vi.mock("../../api/lib/errorHandling.js", () => ({
  handleProviderError: vi.fn(),
  logError: vi.fn(),
  sendSafeErrorResponse: (_res: any, err: any, status = 500, opts?: { fallbackMessage?: string }) =>
    _res.status(status).json({ error: opts?.fallbackMessage ?? err?.message ?? "error" }),
}));

vi.mock("../../api/lib/ipv6.js", () => ({
  getPanelIpv6PrefixRangesForRdns: vi.fn(() => []),
  ipv6AddressInRange: vi.fn(() => false),
  ipv6AddressOwnedByLinodeInstance: vi.fn(() => false),
}));

vi.mock("../../api/lib/providerTokens.js", () => ({
  normalizeProviderToken: vi.fn(async () => "token"),
}));

vi.mock("../../api/lib/authorizedKeys.js", () => ({
  resolveAuthorizedKeys: vi.fn(async () => []),
}));

vi.mock("../../api/lib/platformInstance.js", () => ({
  isPlatformIncludedConfig: vi.fn(() => false),
}));

vi.mock("../../api/middleware/auth.js", () => ({
  authenticateToken: (req: any, _res: any, next: () => void) => {
    req.user = { id: "user-1", organizationId: "org-1", role: "member" };
    next();
  },
  requireOrganization: (_req: any, _res: any, next: () => void) => next(),
}));

vi.mock("../../api/services/activityLogger.js", () => ({
  logActivity: vi.fn(async () => undefined),
}));

vi.mock("../../api/services/authService.js", () => ({
  AuthService: {},
}));

vi.mock("../../api/services/billingService.js", () => ({
  BillingService: {},
}));

vi.mock("../../api/services/egressBillingService.js", () => ({
  EgressBillingService: {
    captureDeletionSnapshot: vi.fn(async () => undefined),
  },
}));

vi.mock("../../api/services/reservedIpService.js", () => ({
  claimReservedIpForCreate: vi.fn(),
  linkReservedIpToVps: vi.fn(),
  releaseReservedIpClaim: vi.fn(),
  ReservedIpError: class ReservedIpError extends Error {},
}));

vi.mock("../../api/services/linodeService.js", () => ({
  linodeService: {},
}));

vi.mock("../../api/services/roles.js", () => ({
  RoleService: {
    checkPermission: mockedCheckPermission,
  },
}));

import vpsInstancesRouter from "../../api/routes/vps/instances.js";
import vpsStatsRouter from "../../api/routes/vps/stats.js";
import { authenticateToken, requireOrganization } from "../../api/middleware/auth.js";

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/vps", vpsInstancesRouter);
  return app;
}

// stats.js has no router-level auth — the production mount applies it one
// level up in routes/vps/index.ts, so mirror that here.
function makeStatsApp() {
  const app = express();
  app.use(express.json());
  app.use(authenticateToken, requireOrganization);
  app.use("/api/vps/stats", vpsStatsRouter);
  return app;
}

describe("GET /api/vps/uptime-summary", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedTransaction.mockReset();
    mockedCheckPermission.mockReset();
    mockedCheckPermission.mockResolvedValue(true);
  });

  it("excludes deleted VPS rows from billing uptime totals", async () => {
    const runningRow = {
      id: "running-1",
      label: "active-vps",
      status: "running",
      created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      deleted_at: null,
      last_billed_at: null,
      plan_id: "plan-1",
      base_price: "3.65",
      markup_price: "1.46",
      provider_plan_id: "g6-nanode-1",
    };
    const deletedRow = {
      id: "deleted-1",
      label: "deleted-vps",
      status: "deleted",
      created_at: new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString(),
      deleted_at: null,
      last_billed_at: null,
      plan_id: "plan-1",
      base_price: "3.65",
      markup_price: "1.46",
      provider_plan_id: "g6-nanode-1",
    };

    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM vps_instances vi")) {
        if (sql.includes("vi.status <> 'deleted'")) {
          return { rows: [runningRow] };
        }
        return { rows: [runningRow, deletedRow] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get("/api/vps/uptime-summary");

    expect(res.status).toBe(200);
    expect(res.body.vpsInstances).toHaveLength(1);
    expect(res.body.vpsInstances[0].label).toBe("active-vps");
    expect(res.body.vpsInstances[0].status).toBe("running");
    expect(
      mockedQuery.mock.calls.some(
        ([sql]) => typeof sql === "string" && sql.includes("vi.status <> 'deleted'"),
      ),
    ).toBe(true);
  });
});

describe("GET /api/vps/stats/uptime-summary", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedCheckPermission.mockReset();
    mockedCheckPermission.mockResolvedValue(true);
  });

  it("excludes deleted VPS rows, matching the /vps/uptime-summary sibling", async () => {
    const runningRow = {
      id: "running-1",
      label: "active-vps",
      status: "running",
      created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      last_billed_at: null,
      plan_id: "plan-1",
      base_price: "3.65",
      markup_price: "1.46",
      provider_plan_id: "g6-nanode-1",
    };

    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM vps_instances vi")) {
        if (sql.includes("vi.status <> 'deleted'")) {
          return { rows: [runningRow] };
        }
        return {
          rows: [
            runningRow,
            { ...runningRow, id: "deleted-1", label: "deleted-vps", status: "deleted" },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(makeStatsApp()).get("/api/vps/stats/uptime-summary");

    expect(res.status).toBe(200);
    expect(res.body.vpsInstances).toHaveLength(1);
    expect(res.body.vpsInstances[0].label).toBe("active-vps");
    expect(res.body.vpsInstances[0]).not.toHaveProperty("deletedAt");
    expect(
      mockedQuery.mock.calls.some(
        ([sql]) => typeof sql === "string" && sql.includes("vi.status <> 'deleted'"),
      ),
    ).toBe(true);
  });
});
