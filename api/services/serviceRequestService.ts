/**
 * Service work queues — staff-mediated transfer / cancellation / upgrade /
 * downgrade requests. Approve executes cancel (and VPS resize when the payload
 * has a target plan). Transfer stays staff-mediated. Reject is status-only.
 */
import type { Request } from "express";
import { query } from "../lib/database.js";
import { ValidationPatterns } from "../lib/validation.js";
import { logActivity } from "./activityLogger.js";

export const SERVICE_REQUEST_TYPES = ["vps", "hosting", "platform"] as const;
export const SERVICE_REQUEST_KINDS = [
  "transfer",
  "cancellation",
  "upgrade",
  "downgrade",
] as const;
export const SERVICE_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "completed",
] as const;
export const CUSTOMER_SERVICE_REQUEST_KINDS = [
  "cancellation",
  "upgrade",
  "downgrade",
] as const;

export type ServiceRequestType = (typeof SERVICE_REQUEST_TYPES)[number];
export type ServiceRequestKind = (typeof SERVICE_REQUEST_KINDS)[number];
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];

const PAYLOAD_MAX_BYTES = 16_384;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export class ServiceRequestError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "SERVICE_REQUEST_ERROR") {
    super(message);
    this.name = "ServiceRequestError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ServiceRequestRecord {
  id: string;
  organization_id: string;
  organization_name?: string | null;
  service_type: ServiceRequestType;
  service_id: string;
  service_label?: string | null;
  kind: ServiceRequestKind;
  status: ServiceRequestStatus;
  payload: Record<string, unknown>;
  requested_by: string | null;
  requested_by_email?: string | null;
  requested_by_name?: string | null;
  reviewed_by: string | null;
  reviewed_by_email?: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ServiceRequestSummary {
  pending: number;
  approved: number;
  rejected: number;
  completed: number;
  all: number;
}

export interface ListServiceRequestsResult {
  requests: ServiceRequestRecord[];
  total: number;
  summary: ServiceRequestSummary;
}

const LIST_SELECT = `
  SELECT
    sr.id,
    sr.organization_id,
    o.name AS organization_name,
    sr.service_type,
    sr.service_id,
    CASE sr.service_type
      WHEN 'vps' THEN vi.label
      WHEN 'hosting' THEN COALESCE(NULLIF(hs.domain, ''), hs.id::text)
      WHEN 'platform' THEN ps.label
    END AS service_label,
    sr.kind,
    sr.status,
    sr.payload,
    sr.requested_by,
    ru.email AS requested_by_email,
    ru.name AS requested_by_name,
    sr.reviewed_by,
    vu.email AS reviewed_by_email,
    sr.reviewed_at,
    sr.review_note,
    sr.created_at,
    sr.updated_at
  FROM service_requests sr
  JOIN organizations o ON o.id = sr.organization_id
  LEFT JOIN users ru ON ru.id = sr.requested_by
  LEFT JOIN users vu ON vu.id = sr.reviewed_by
  LEFT JOIN vps_instances vi
    ON sr.service_type = 'vps' AND vi.id = sr.service_id
  LEFT JOIN hosting_subscriptions hs
    ON sr.service_type = 'hosting' AND hs.id = sr.service_id
  LEFT JOIN platform_servers ps
    ON sr.service_type = 'platform' AND ps.id = sr.service_id
`;

const EMPTY_SUMMARY: ServiceRequestSummary = {
  pending: 0,
  approved: 0,
  rejected: 0,
  completed: 0,
  all: 0,
};

export function isMissingServiceRequestsTable(error: unknown): boolean {
  const err = error as { code?: string; message?: string };
  if (err?.code === "42P01") return true;
  const message = String(err?.message || "").toLowerCase();
  return message.includes("service_requests") && message.includes("does not exist");
}

export function isServiceRequestType(value: unknown): value is ServiceRequestType {
  return (
    typeof value === "string" &&
    (SERVICE_REQUEST_TYPES as readonly string[]).includes(value)
  );
}

export function isServiceRequestKind(value: unknown): value is ServiceRequestKind {
  return (
    typeof value === "string" &&
    (SERVICE_REQUEST_KINDS as readonly string[]).includes(value)
  );
}

export function isServiceRequestStatus(
  value: unknown,
): value is ServiceRequestStatus {
  return (
    typeof value === "string" &&
    (SERVICE_REQUEST_STATUSES as readonly string[]).includes(value)
  );
}

function requireUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !ValidationPatterns.uuid.test(value)) {
    throw new ServiceRequestError(`${field} must be a valid UUID`, 400, "VALIDATION_ERROR");
  }
  return value;
}

function normalizePayload(input: unknown): Record<string, unknown> {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new ServiceRequestError("payload must be an object", 400, "VALIDATION_ERROR");
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(input);
  } catch {
    throw new ServiceRequestError("payload is not serializable", 400, "VALIDATION_ERROR");
  }
  if (serialized.length > PAYLOAD_MAX_BYTES) {
    throw new ServiceRequestError("payload is too large", 400, "VALIDATION_ERROR");
  }
  return JSON.parse(serialized) as Record<string, unknown>;
}

function mapRow(row: Record<string, unknown>): ServiceRequestRecord {
  const payload =
    row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {};
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    organization_name: (row.organization_name as string | null) ?? null,
    service_type: row.service_type as ServiceRequestType,
    service_id: String(row.service_id),
    service_label: (row.service_label as string | null) ?? null,
    kind: row.kind as ServiceRequestKind,
    status: row.status as ServiceRequestStatus,
    payload,
    requested_by: (row.requested_by as string | null) ?? null,
    requested_by_email: (row.requested_by_email as string | null) ?? null,
    requested_by_name: (row.requested_by_name as string | null) ?? null,
    reviewed_by: (row.reviewed_by as string | null) ?? null,
    reviewed_by_email: (row.reviewed_by_email as string | null) ?? null,
    reviewed_at: row.reviewed_at ? String(row.reviewed_at) : null,
    review_note: (row.review_note as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function assertServiceOwned(
  serviceType: ServiceRequestType,
  serviceId: string,
  organizationId: string,
): Promise<{ label: string | null }> {
  if (serviceType === "vps") {
    const result = await query(
      `SELECT id, label
       FROM vps_instances
       WHERE id = $1
         AND organization_id = $2
         AND deleted_at IS NULL`,
      [serviceId, organizationId],
    );
    if (result.rows.length === 0) {
      throw new ServiceRequestError("VPS not found in this organization", 404, "SERVICE_NOT_FOUND");
    }
    return { label: result.rows[0].label ?? null };
  }

  if (serviceType === "hosting") {
    const result = await query(
      `SELECT id, domain
       FROM hosting_subscriptions
       WHERE id = $1
         AND organization_id = $2
         AND status <> 'cancelled'`,
      [serviceId, organizationId],
    );
    if (result.rows.length === 0) {
      throw new ServiceRequestError(
        "Hosting subscription not found in this organization",
        404,
        "SERVICE_NOT_FOUND",
      );
    }
    return { label: result.rows[0].domain ?? null };
  }

  const result = await query(
    `SELECT id, label
     FROM platform_servers
     WHERE id = $1
       AND organization_id = $2
       AND status <> 'destroyed'`,
    [serviceId, organizationId],
  );
  if (result.rows.length === 0) {
    throw new ServiceRequestError(
      "App Platform server not found in this organization",
      404,
      "SERVICE_NOT_FOUND",
    );
  }
  return { label: result.rows[0].label ?? null };
}

function wrapDbError(error: unknown): never {
  if (error instanceof ServiceRequestError) throw error;
  const err = error as { code?: string };
  if (isMissingServiceRequestsTable(error)) {
    throw new ServiceRequestError(
      "Service request queue is not available",
      503,
      "SERVICE_REQUESTS_UNAVAILABLE",
    );
  }
  if (err?.code === "23505") {
    throw new ServiceRequestError(
      "A pending request of this kind already exists for this service",
      409,
      "SERVICE_REQUEST_PENDING",
    );
  }
  throw error;
}

async function loadRequest(id: string): Promise<ServiceRequestRecord> {
  try {
    const result = await query(`${LIST_SELECT} WHERE sr.id = $1`, [id]);
    if (result.rows.length === 0) {
      throw new ServiceRequestError("Service request not found", 404, "NOT_FOUND");
    }
    return mapRow(result.rows[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createServiceRequest(input: {
  organizationId: string;
  serviceType: unknown;
  serviceId: unknown;
  kind: unknown;
  payload?: unknown;
  requestedBy: string | null;
  actorUserId: string;
  source: "customer" | "admin";
  req?: Request;
}): Promise<ServiceRequestRecord> {
  const organizationId = requireUuid(input.organizationId, "organization_id");
  const serviceId = requireUuid(input.serviceId, "service_id");

  if (!isServiceRequestType(input.serviceType)) {
    throw new ServiceRequestError(
      "service_type must be vps, hosting, or platform",
      400,
      "VALIDATION_ERROR",
    );
  }
  if (!isServiceRequestKind(input.kind)) {
    throw new ServiceRequestError(
      "kind must be transfer, cancellation, upgrade, or downgrade",
      400,
      "VALIDATION_ERROR",
    );
  }
  if (
    input.source === "customer" &&
    !(CUSTOMER_SERVICE_REQUEST_KINDS as readonly string[]).includes(input.kind)
  ) {
    throw new ServiceRequestError(
      "Transfer requests must be created by staff",
      403,
      "TRANSFER_STAFF_ONLY",
    );
  }

  const payload = normalizePayload(input.payload);
  const owned = await assertServiceOwned(input.serviceType, serviceId, organizationId);

  let inserted: Record<string, unknown>;
  try {
    const result = await query(
      `INSERT INTO service_requests (
         organization_id, service_type, service_id, kind, status, payload, requested_by
       ) VALUES ($1, $2, $3, $4, 'pending', $5::jsonb, $6)
       RETURNING *`,
      [
        organizationId,
        input.serviceType,
        serviceId,
        input.kind,
        JSON.stringify(payload),
        input.requestedBy,
      ],
    );
    inserted = result.rows[0];
  } catch (error) {
    wrapDbError(error);
  }

  const record = await loadRequest(String(inserted.id)).catch(() =>
    mapRow({
      ...inserted,
      organization_name: null,
      service_label: owned.label,
    }),
  );

  await logActivity(
    {
      userId: input.actorUserId,
      organizationId,
      eventType: "service.request.created",
      entityType: "service_request",
      entityId: record.id,
      message: `${input.source === "admin" ? "Staff filed" : "Customer requested"} a ${input.kind} for ${input.serviceType} ${owned.label || serviceId}`,
      status: "info",
      metadata: {
        kind: input.kind,
        service_type: input.serviceType,
        service_id: serviceId,
        source: input.source,
      },
    },
    input.req,
  );

  return record;
}

export async function listServiceRequests(filters: {
  kind?: unknown;
  status?: unknown;
  organizationId?: unknown;
  serviceType?: unknown;
  serviceId?: unknown;
  limit?: unknown;
  offset?: unknown;
}): Promise<ListServiceRequestsResult> {
  const where: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (filters.kind !== undefined && filters.kind !== "" && filters.kind !== "all") {
    if (!isServiceRequestKind(filters.kind)) {
      throw new ServiceRequestError("Invalid kind filter", 400, "VALIDATION_ERROR");
    }
    where.push(`sr.kind = $${idx++}`);
    params.push(filters.kind);
  }

  if (
    filters.status !== undefined &&
    filters.status !== "" &&
    filters.status !== "all"
  ) {
    if (!isServiceRequestStatus(filters.status)) {
      throw new ServiceRequestError("Invalid status filter", 400, "VALIDATION_ERROR");
    }
    where.push(`sr.status = $${idx++}`);
    params.push(filters.status);
  }

  if (filters.organizationId) {
    where.push(`sr.organization_id = $${idx++}`);
    params.push(requireUuid(filters.organizationId, "organization_id"));
  }

  if (filters.serviceType || filters.serviceId) {
    if (!isServiceRequestType(filters.serviceType)) {
      throw new ServiceRequestError("service_type is required with service_id", 400, "VALIDATION_ERROR");
    }
    where.push(`sr.service_type = $${idx++}`);
    params.push(filters.serviceType);
    if (filters.serviceId) {
      where.push(`sr.service_id = $${idx++}`);
      params.push(requireUuid(filters.serviceId, "service_id"));
    }
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limitRaw = Number(filters.limit ?? DEFAULT_LIMIT);
  const offsetRaw = Number(filters.offset ?? 0);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limitRaw)))
    : DEFAULT_LIMIT;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.trunc(offsetRaw)) : 0;

  try {
    const summaryWhere = where.filter((_, i) => {
      // Rebuild summary without the status predicate so badge counts stay useful
      // while viewing a single status. Kind / org / service filters still apply.
      const clause = where[i];
      return !clause.startsWith("sr.status =");
    });
    // The status filter is always appended last when present; drop it from
    // summary by reconstructing from kind/org/service only.
    const summaryParams = [...params];
    const statusFilterIndex = where.findIndex((clause) => clause.startsWith("sr.status ="));
    if (statusFilterIndex >= 0) {
      summaryParams.splice(statusFilterIndex, 1);
    }
    const summaryWhereSql = summaryWhere.length
      ? `WHERE ${summaryWhere.join(" AND ")}`
      : "";

    const summaryResult = await query(
      `SELECT
         COUNT(*)::int AS all_count,
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
         COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed
       FROM service_requests sr
       ${summaryWhereSql}`,
      summaryParams,
    );

    const listResult = await query(
      `${LIST_SELECT}
       ${whereSql}
       ORDER BY sr.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset],
    );

    const countResult = await query(
      `SELECT COUNT(*)::int AS total
       FROM service_requests sr
       ${whereSql}`,
      params,
    );

    const summaryRow = summaryResult.rows[0] || {};
    return {
      requests: listResult.rows.map((row) => mapRow(row)),
      total: Number(countResult.rows[0]?.total ?? 0),
      summary: {
        pending: Number(summaryRow.pending ?? 0),
        approved: Number(summaryRow.approved ?? 0),
        rejected: Number(summaryRow.rejected ?? 0),
        completed: Number(summaryRow.completed ?? 0),
        all: Number(summaryRow.all_count ?? 0),
      },
    };
  } catch (error) {
    if (isMissingServiceRequestsTable(error)) {
      return { requests: [], total: 0, summary: { ...EMPTY_SUMMARY } };
    }
    if (error instanceof ServiceRequestError) throw error;
    throw error;
  }
}

export async function getServiceRequestById(id: string): Promise<ServiceRequestRecord> {
  requireUuid(id, "id");
  return loadRequest(id);
}

export async function transitionServiceRequest(input: {
  id: string;
  action: "approve" | "reject" | "complete";
  actorUserId: string;
  reviewNote?: unknown;
  req?: Request;
}): Promise<ServiceRequestRecord> {
  const id = requireUuid(input.id, "id");
  const current = await loadRequest(id);

  const allowed: Record<string, ServiceRequestStatus> = {
    approve: "approved",
    reject: "rejected",
    complete: "completed",
  };
  const nextStatus = allowed[input.action];
  if (!nextStatus) {
    throw new ServiceRequestError("Invalid action", 400, "VALIDATION_ERROR");
  }

  if (input.action === "approve" || input.action === "reject") {
    if (current.status !== "pending") {
      throw new ServiceRequestError(
        `Only pending requests can be ${input.action}d`,
        409,
        "INVALID_STATUS",
      );
    }
  } else if (current.status !== "approved") {
    throw new ServiceRequestError(
      "Only approved requests can be marked completed",
      409,
      "INVALID_STATUS",
    );
  }

  let reviewNote: string | null = current.review_note;
  if (input.reviewNote !== undefined) {
    if (input.reviewNote != null && typeof input.reviewNote !== "string") {
      throw new ServiceRequestError("review_note must be a string", 400, "VALIDATION_ERROR");
    }
    reviewNote = input.reviewNote ? String(input.reviewNote).slice(0, 2000) : null;
  }

  try {
    await query(
      `UPDATE service_requests
       SET status = $2,
           reviewed_by = $3,
           reviewed_at = NOW(),
           review_note = $4,
           updated_at = NOW()
       WHERE id = $1`,
      [id, nextStatus, input.actorUserId, reviewNote],
    );
  } catch (error) {
    wrapDbError(error);
  }

  const eventType =
    input.action === "approve"
      ? "service.request.approved"
      : input.action === "reject"
        ? "service.request.rejected"
        : "service.request.completed";

  await logActivity(
    {
      userId: input.actorUserId,
      organizationId: current.organization_id,
      eventType,
      entityType: "service_request",
      entityId: id,
      message: `Service ${current.kind} request ${nextStatus} for ${current.service_type} ${current.service_label || current.service_id}`,
      status: input.action === "reject" ? "warning" : "success",
      metadata: {
        kind: current.kind,
        service_type: current.service_type,
        service_id: current.service_id,
        previous_status: current.status,
        status: nextStatus,
        review_note: reviewNote,
      },
    },
    input.req,
  );

  if (input.action !== "approve") {
    return loadRequest(id);
  }

  const { executeApprovedServiceRequest } = await import("./serviceRequestActions.js");
  try {
    const execution = await executeApprovedServiceRequest(
      { ...current, status: "approved", review_note: reviewNote },
      input.actorUserId,
    );
    if (execution.outcome === "completed") {
      return transitionServiceRequest({
        id,
        action: "complete",
        actorUserId: input.actorUserId,
        reviewNote: execution.note ?? reviewNote,
        req: input.req,
      });
    }
    if (execution.note) {
      await query(
        `UPDATE service_requests SET review_note = $2, updated_at = NOW() WHERE id = $1`,
        [id, execution.note.slice(0, 2000)],
      );
    }
    return loadRequest(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to execute request";
    await query(
      `UPDATE service_requests
       SET review_note = $2, updated_at = NOW()
       WHERE id = $1`,
      [id, message.slice(0, 2000)],
    );
    throw error instanceof ServiceRequestError
      ? error
      : new ServiceRequestError(message, 502, "SERVICE_REQUEST_EXECUTE_FAILED");
  }
}
