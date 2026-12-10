import { beforeEach, describe, expect, it, vi } from "vitest";

const dbCalls: { text: string; params?: unknown[] }[] = [];
let insertError: { code?: string; message?: string } | null = null;
let missingTable = false;
let ownedRows: Record<string, unknown>[] = [{ id: "svc-1", label: "web-1" }];
let requestRows: Record<string, unknown>[] = [];
let summaryRow = {
  all_count: 0,
  pending: 0,
  approved: 0,
  rejected: 0,
  completed: 0,
};
let countTotal = 0;

vi.mock("../../api/lib/database.js", () => ({
  query: async (text: string, params?: unknown[]) => {
    const sql = text.replace(/\s+/g, " ");
    dbCalls.push({ text: sql, params });
    if (missingTable && sql.includes("service_requests")) {
      const err = new Error('relation "service_requests" does not exist') as Error & {
        code: string;
      };
      err.code = "42P01";
      throw err;
    }
    if (sql.includes("FROM vps_instances") || sql.includes("FROM hosting_subscriptions") || sql.includes("FROM platform_servers")) {
      return { rows: ownedRows };
    }
    if (sql.includes("INSERT INTO service_requests")) {
      if (insertError) {
        throw Object.assign(new Error(insertError.message || "insert failed"), insertError);
      }
      const row = {
        id: "44444444-4444-4444-8444-444444444444",
        organization_id: params?.[0],
        service_type: params?.[1],
        service_id: params?.[2],
        kind: params?.[3],
        status: "pending",
        payload: JSON.parse(String(params?.[4] || "{}")),
        requested_by: params?.[5],
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
        created_at: "2026-09-18T00:00:00.000Z",
        updated_at: "2026-09-18T00:00:00.000Z",
      };
      requestRows = [row];
      return { rows: [row] };
    }
    if (sql.includes("UPDATE service_requests")) {
      if (sql.includes("SET review_note") && !sql.includes("status =")) {
        requestRows = requestRows.map((row) => ({
          ...row,
          review_note: params?.[1],
          updated_at: "2026-09-18T01:00:00.000Z",
        }));
        return { rows: requestRows, rowCount: requestRows.length };
      }
      requestRows = requestRows.map((row) => ({
        ...row,
        status: params?.[1],
        reviewed_by: params?.[2],
        review_note: params?.[3],
        reviewed_at: "2026-09-18T01:00:00.000Z",
        updated_at: "2026-09-18T01:00:00.000Z",
      }));
      return { rows: requestRows, rowCount: requestRows.length };
    }
    if (sql.includes("COUNT(*) FILTER")) {
      return { rows: [summaryRow] };
    }
    if (sql.includes("SELECT COUNT(*)::int AS total")) {
      return { rows: [{ total: countTotal }] };
    }
    if (sql.includes("FROM service_requests sr")) {
      return { rows: requestRows };
    }
    return { rows: [] };
  },
}));

const logActivity = vi.fn(async () => {});
vi.mock("../../api/services/activityLogger.js", () => ({
  logActivity: (...args: unknown[]) => logActivity(...args),
}));

vi.mock("../../api/services/serviceRequestActions.js", () => ({
  executeApprovedServiceRequest: async () => ({ outcome: "approved" }),
  listServicesForOrganization: async () => [],
}));

import {
  createServiceRequest,
  listServiceRequests,
  ServiceRequestError,
  transitionServiceRequest,
} from "../../api/services/serviceRequestService.js";

const ORG = "11111111-1111-4111-8111-111111111111";
const SVC = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const REQ = "44444444-4444-4444-8444-444444444444";

function seedRequest(overrides: Record<string, unknown> = {}) {
  requestRows = [
    {
      id: REQ,
      organization_id: ORG,
      organization_name: "Acme",
      service_type: "vps",
      service_id: SVC,
      service_label: "web-1",
      kind: "cancellation",
      status: "pending",
      payload: { source: "customer" },
      requested_by: USER,
      requested_by_email: "user@example.com",
      requested_by_name: "User",
      reviewed_by: null,
      reviewed_by_email: null,
      reviewed_at: null,
      review_note: null,
      created_at: "2026-09-18T00:00:00.000Z",
      updated_at: "2026-09-18T00:00:00.000Z",
      ...overrides,
    },
  ];
}

beforeEach(() => {
  dbCalls.length = 0;
  insertError = null;
  missingTable = false;
  ownedRows = [{ id: SVC, label: "web-1", domain: "example.com" }];
  requestRows = [];
  summaryRow = { all_count: 0, pending: 0, approved: 0, rejected: 0, completed: 0 };
  countTotal = 0;
  logActivity.mockClear();
});

describe("createServiceRequest", () => {
  it("inserts a pending row and logs service.request.created", async () => {
    const record = await createServiceRequest({
      organizationId: ORG,
      serviceType: "vps",
      serviceId: SVC,
      kind: "cancellation",
      payload: { note: "done with it", source: "customer" },
      requestedBy: USER,
      actorUserId: USER,
      source: "customer",
    });
    expect(record.status).toBe("pending");
    expect(record.kind).toBe("cancellation");
    const insert = dbCalls.find((call) => call.text.includes("INSERT INTO service_requests"));
    expect(insert?.params?.[3]).toBe("cancellation");
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "service.request.created" }),
      undefined,
    );
  });

  it("rejects invalid kinds", async () => {
    await expect(
      createServiceRequest({
        organizationId: ORG,
        serviceType: "vps",
        serviceId: SVC,
        kind: "rebuild",
        requestedBy: USER,
        actorUserId: USER,
        source: "customer",
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });
  });

  it("blocks customer transfer requests", async () => {
    await expect(
      createServiceRequest({
        organizationId: ORG,
        serviceType: "vps",
        serviceId: SVC,
        kind: "transfer",
        requestedBy: USER,
        actorUserId: USER,
        source: "customer",
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "TRANSFER_STAFF_ONLY" });
  });

  it("allows admin transfer requests", async () => {
    const record = await createServiceRequest({
      organizationId: ORG,
      serviceType: "vps",
      serviceId: SVC,
      kind: "transfer",
      payload: { target_organization_id: ORG },
      requestedBy: USER,
      actorUserId: USER,
      source: "admin",
    });
    expect(record.kind).toBe("transfer");
  });

  it("returns 404 when the service is not in the organization", async () => {
    ownedRows = [];
    await expect(
      createServiceRequest({
        organizationId: ORG,
        serviceType: "vps",
        serviceId: SVC,
        kind: "cancellation",
        requestedBy: USER,
        actorUserId: USER,
        source: "customer",
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: "SERVICE_NOT_FOUND" });
  });

  it("maps unique pending collisions to 409", async () => {
    insertError = { code: "23505", message: "duplicate key" };
    await expect(
      createServiceRequest({
        organizationId: ORG,
        serviceType: "vps",
        serviceId: SVC,
        kind: "cancellation",
        requestedBy: USER,
        actorUserId: USER,
        source: "customer",
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: "SERVICE_REQUEST_PENDING" });
  });

  it("maps a missing table to 503", async () => {
    missingTable = true;
    await expect(
      createServiceRequest({
        organizationId: ORG,
        serviceType: "vps",
        serviceId: SVC,
        kind: "cancellation",
        requestedBy: USER,
        actorUserId: USER,
        source: "customer",
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: "SERVICE_REQUESTS_UNAVAILABLE" });
  });
});

describe("listServiceRequests", () => {
  it("applies kind and status filters and clamps limit", async () => {
    seedRequest();
    countTotal = 1;
    summaryRow = { all_count: 2, pending: 2, approved: 0, rejected: 0, completed: 0 };
    const result = await listServiceRequests({
      kind: "cancellation",
      status: "pending",
      limit: 999,
      offset: -5,
    });
    expect(result.requests).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.summary.pending).toBe(2);
    const list = dbCalls.find((call) => call.text.includes("LIMIT"));
    expect(list?.params?.slice(-2)).toEqual([100, 0]);
    expect(list?.text).toContain("sr.kind = $1");
    expect(list?.text).toContain("sr.status = $2");
  });

  it("returns an empty queue when the table is missing", async () => {
    missingTable = true;
    const result = await listServiceRequests({ kind: "all" });
    expect(result).toEqual({
      requests: [],
      total: 0,
      summary: { pending: 0, approved: 0, rejected: 0, completed: 0, all: 0 },
    });
  });

  it("rejects an unknown status filter", async () => {
    await expect(listServiceRequests({ status: "running" })).rejects.toBeInstanceOf(
      ServiceRequestError,
    );
  });
});

describe("transitionServiceRequest", () => {
  it("approves a pending request and logs activity", async () => {
    seedRequest();
    const updated = await transitionServiceRequest({
      id: REQ,
      action: "approve",
      actorUserId: USER,
    });
    expect(updated.status).toBe("approved");
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "service.request.approved" }),
      undefined,
    );
  });

  it("rejects a pending request with a note", async () => {
    seedRequest();
    const updated = await transitionServiceRequest({
      id: REQ,
      action: "reject",
      actorUserId: USER,
      reviewNote: "Keep the box",
    });
    expect(updated.status).toBe("rejected");
    expect(updated.review_note).toBe("Keep the box");
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "service.request.rejected", status: "warning" }),
      undefined,
    );
  });

  it("refuses to approve a non-pending request", async () => {
    seedRequest({ status: "rejected" });
    await expect(
      transitionServiceRequest({ id: REQ, action: "approve", actorUserId: USER }),
    ).rejects.toMatchObject({ statusCode: 409, code: "INVALID_STATUS" });
  });

  it("marks an approved request completed", async () => {
    seedRequest({ status: "approved" });
    const updated = await transitionServiceRequest({
      id: REQ,
      action: "complete",
      actorUserId: USER,
    });
    expect(updated.status).toBe("completed");
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "service.request.completed" }),
      undefined,
    );
  });

  it("refuses to complete a pending request", async () => {
    seedRequest({ status: "pending" });
    await expect(
      transitionServiceRequest({ id: REQ, action: "complete", actorUserId: USER }),
    ).rejects.toMatchObject({ statusCode: 409, code: "INVALID_STATUS" });
  });
});
