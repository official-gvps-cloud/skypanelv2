/**
 * Support-desk parity helpers (B7): departments, CSAT, guest-ticket tokens,
 * and first-response averages.
 *
 * Routes stay thin — validation, SQL, and response shaping for the new desk
 * bits live here so they can be unit-tested without spinning Express.
 */

import crypto from "crypto";
import { query } from "../lib/database.js";
import { generateSecureToken, hashApiKey } from "../lib/secureRandom.js";
import { resolveClientBaseUrl } from "../lib/clientBaseUrl.js";
import { isTerminalStatus } from "../lib/ticketLifecycle.js";

export const GUEST_TICKET_TOKEN_BYTES = 32;
/** 32 bytes → 64 hex chars. */
export const GUEST_TICKET_TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

export const CSAT_MIN = 1;
export const CSAT_MAX = 5;

export interface TicketDepartment {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  is_active: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
  ticket_count?: number;
}

export interface AvgFirstResponseMetric {
  avg_first_response_seconds: number | null;
  avg_first_response_sample: number;
  avg_first_response_label: string | null;
}

export interface CsatEligibility {
  ok: true;
}

export interface CsatIneligible {
  ok: false;
  status: number;
  error: string;
}

export type CsatCheck = CsatEligibility | CsatIneligible;

export function isCsatIneligible(check: CsatCheck): check is CsatIneligible {
  return check.ok === false;
}

export interface GuestTicketView {
  id: string;
  subject: string;
  message: string;
  status: string;
  priority: string;
  category: string;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  department_id?: string | null;
  department_name?: string | null;
  csat_score?: number | null;
  csat_comment?: string | null;
  csat_submitted_at?: string | null;
}

export interface GuestReplyView {
  id: string;
  ticket_id: string;
  message: string;
  created_at: string;
  sender_type: "user" | "admin";
  sender_name: string;
}

// ---------------------------------------------------------------------------
// Guest token
// ---------------------------------------------------------------------------

export function generateGuestTicketToken(): string {
  return generateSecureToken(GUEST_TICKET_TOKEN_BYTES);
}

export function hashGuestTicketToken(token: string): string {
  return hashApiKey(String(token || ""));
}

export function isGuestTicketTokenFormat(token: unknown): token is string {
  return typeof token === "string" && GUEST_TICKET_TOKEN_PATTERN.test(token);
}

export function guestTicketTokensMatch(
  plaintext: string,
  stored: string | null | undefined,
): boolean {
  if (!stored || !plaintext) return false;
  const a = Buffer.from(plaintext, "utf8");
  const b = Buffer.from(String(stored), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildGuestTicketUrl(token: string, baseUrl?: string): string {
  const base = (baseUrl || resolveClientBaseUrl()).replace(/\/+$/, "");
  return `${base}/support/guest/${token}`;
}

export function appendGuestReturnLink(message: string, url: string): string {
  const trimmed = (message || "").trim();
  const suffix = `View and reply without signing in: ${url}`;
  if (!trimmed) return suffix;
  if (trimmed.includes(url)) return trimmed;
  return `${trimmed}\n\n${suffix}`;
}

/**
 * Strip the capability secret from a ticket row. Admin callers can opt into
 * a computed `guest_access_url` (never the raw token).
 */
export function stripGuestAccessSecret<T extends Record<string, unknown>>(
  row: T,
  options: { includeUrl?: boolean } = {},
): T {
  const { guest_access_token: token, ...rest } = row as T & {
    guest_access_token?: string | null;
  };
  const out = { ...rest } as T;
  if (options.includeUrl && typeof token === "string" && token.length > 0) {
    (out as T & { guest_access_url?: string }).guest_access_url =
      buildGuestTicketUrl(token);
  }
  return out;
}

export function sanitizeGuestTicket(row: Record<string, unknown>): GuestTicketView {
  const stripped = stripGuestAccessSecret(row);
  return {
    id: String(stripped.id),
    subject: String(stripped.subject ?? ""),
    message: String(stripped.message ?? ""),
    status: String(stripped.status ?? ""),
    priority: String(stripped.priority ?? ""),
    category: String(stripped.category ?? ""),
    created_at: String(stripped.created_at ?? ""),
    updated_at: String(stripped.updated_at ?? ""),
    closed_at: (stripped.closed_at as string | null | undefined) ?? null,
    department_id: (stripped.department_id as string | null | undefined) ?? null,
    department_name: (stripped.department_name as string | null | undefined) ?? null,
    csat_score:
      stripped.csat_score == null ? null : Number(stripped.csat_score),
    csat_comment: (stripped.csat_comment as string | null | undefined) ?? null,
    csat_submitted_at:
      (stripped.csat_submitted_at as string | null | undefined) ?? null,
  };
}

export function sanitizeGuestReplies(rows: unknown[]): GuestReplyView[] {
  if (!Array.isArray(rows)) return [];
  const out: GuestReplyView[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (r.is_internal === true) continue;
    const id = r.id;
    const ticketId = r.ticket_id;
    const message = r.message;
    const createdAt = r.created_at;
    if (
      typeof id !== "string" ||
      typeof ticketId !== "string" ||
      typeof message !== "string" ||
      typeof createdAt !== "string"
    ) {
      continue;
    }
    out.push({
      id,
      ticket_id: ticketId,
      message,
      created_at: createdAt,
      sender_type: r.is_staff_reply === true || r.sender_type === "admin" ? "admin" : "user",
      sender_name:
        r.is_staff_reply === true || r.sender_type === "admin"
          ? "Staff Member"
          : String(r.sender_name || r.sender_email || "You"),
    });
  }
  return out;
}

export async function ensureGuestAccessToken(
  ticketId: string,
): Promise<{ token: string; created: boolean; url: string }> {
  const existing = await query(
    "SELECT guest_access_token FROM support_tickets WHERE id = $1",
    [ticketId],
  );
  if (existing.rows.length === 0) {
    throw Object.assign(new Error("Ticket not found"), { status: 404 });
  }
  const current = existing.rows[0]?.guest_access_token as string | null;
  if (typeof current === "string" && isGuestTicketTokenFormat(current)) {
    return { token: current, created: false, url: buildGuestTicketUrl(current) };
  }
  const token = generateGuestTicketToken();
  await query(
    `UPDATE support_tickets
        SET guest_access_token = $1, updated_at = NOW()
      WHERE id = $2`,
    [token, ticketId],
  );
  return { token, created: true, url: buildGuestTicketUrl(token) };
}

export async function getTicketByGuestToken(token: string): Promise<Record<string, unknown> | null> {
  if (!isGuestTicketTokenFormat(token)) return null;
  const result = await query(
    `SELECT
       st.*,
       dept.name AS department_name,
       dept.slug AS department_slug
      FROM support_tickets st
      LEFT JOIN support_ticket_departments dept ON dept.id = st.department_id
     WHERE st.guest_access_token = $1
     LIMIT 1`,
    [token],
  );
  return result.rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// CSAT
// ---------------------------------------------------------------------------

export function parseCsatScore(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < CSAT_MIN || n > CSAT_MAX) return null;
  return n;
}

export function parseCsatComment(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 2000);
}

/**
 * CSAT is only accepted on a closed ticket, and only once.
 * Resolved-but-not-closed tickets are not yet "done" in this desk.
 */
export function checkCsatEligibility(ticket: {
  status?: string | null;
  csat_submitted_at?: string | Date | null;
}): CsatCheck {
  if (ticket.status !== "closed") {
    return {
      ok: false,
      status: 409,
      error: "Satisfaction can only be submitted on a closed ticket.",
    };
  }
  if (ticket.csat_submitted_at) {
    return {
      ok: false,
      status: 409,
      error: "Satisfaction has already been recorded for this ticket.",
    };
  }
  return { ok: true };
}

export async function submitTicketCsat(
  ticketId: string,
  score: number,
  comment: string | null,
): Promise<Record<string, unknown>> {
  const result = await query(
    `UPDATE support_tickets
        SET csat_score = $1,
            csat_comment = $2,
            csat_submitted_at = NOW(),
            updated_at = NOW()
      WHERE id = $3
        AND status = 'closed'
        AND csat_submitted_at IS NULL
      RETURNING id, status, csat_score, csat_comment, csat_submitted_at`,
    [score, comment, ticketId],
  );
  if (result.rows.length === 0) {
    throw Object.assign(
      new Error("Satisfaction could not be recorded. The ticket may not be closed, or was already rated."),
      { status: 409 },
    );
  }
  return result.rows[0];
}

// ---------------------------------------------------------------------------
// Avg first-response
// ---------------------------------------------------------------------------

export function computeAvgFirstResponseSeconds(
  rows: Array<{ created_at?: string | Date | null; first_responded_at?: string | Date | null }>,
): AvgFirstResponseMetric {
  let sum = 0;
  let sample = 0;
  for (const row of rows) {
    if (!row?.created_at || !row?.first_responded_at) continue;
    const start = new Date(row.created_at).getTime();
    const first = new Date(row.first_responded_at).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(first)) continue;
    const delta = (first - start) / 1000;
    if (delta < 0) continue;
    sum += delta;
    sample += 1;
  }
  if (sample === 0) {
    return {
      avg_first_response_seconds: null,
      avg_first_response_sample: 0,
      avg_first_response_label: null,
    };
  }
  const avg = sum / sample;
  return {
    avg_first_response_seconds: avg,
    avg_first_response_sample: sample,
    avg_first_response_label: formatAvgResponseTime(avg),
  };
}

export function mapAvgFirstResponseRow(row: {
  avg_seconds?: string | number | null;
  sample?: string | number | null;
} | null | undefined): AvgFirstResponseMetric {
  const sample = Number(row?.sample ?? 0) || 0;
  const avg =
    row?.avg_seconds == null || row.avg_seconds === ""
      ? null
      : Number(row.avg_seconds);
  if (sample === 0 || avg == null || !Number.isFinite(avg)) {
    return {
      avg_first_response_seconds: null,
      avg_first_response_sample: sample,
      avg_first_response_label: null,
    };
  }
  return {
    avg_first_response_seconds: avg,
    avg_first_response_sample: sample,
    avg_first_response_label: formatAvgResponseTime(avg),
  };
}

/** Compact label for the admin inbox chip: "2m", "1h 12m", "3d 4h". */
export function formatAvgResponseTime(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) {
    const rem = s % 60;
    return rem >= 15 ? `${minutes}m ${rem}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remMin = minutes % 60;
  if (hours < 48) {
    return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export const AVG_FIRST_RESPONSE_SQL = `
  AVG(EXTRACT(EPOCH FROM (st.first_responded_at - st.created_at)))
    FILTER (WHERE st.first_responded_at IS NOT NULL) AS avg_seconds,
  COUNT(*) FILTER (WHERE st.first_responded_at IS NOT NULL) AS sample
`;

// ---------------------------------------------------------------------------
// Departments
// ---------------------------------------------------------------------------

export function slugifyDepartment(name: string): string {
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "department";
}

function mapDepartmentRow(row: Record<string, unknown>): TicketDepartment {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    description: (row.description as string | null) ?? null,
    is_active: row.is_active === true || row.is_active === "t",
    display_order: Number(row.display_order ?? 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    ticket_count:
      row.ticket_count == null ? undefined : Number(row.ticket_count),
  };
}

export async function listDepartments(options: { includeInactive?: boolean } = {}): Promise<TicketDepartment[]> {
  const { includeInactive = false } = options;
  const result = await query(
    `SELECT d.*,
            COUNT(st.id)::int AS ticket_count
       FROM support_ticket_departments d
       LEFT JOIN support_tickets st ON st.department_id = d.id
      WHERE ($1::boolean = TRUE OR d.is_active = TRUE)
      GROUP BY d.id
      ORDER BY d.display_order ASC, d.name ASC`,
    [includeInactive],
  );
  return (result.rows || []).map(mapDepartmentRow);
}

export async function getDepartmentById(id: string): Promise<TicketDepartment | null> {
  const result = await query(
    `SELECT d.*, COUNT(st.id)::int AS ticket_count
       FROM support_ticket_departments d
       LEFT JOIN support_tickets st ON st.department_id = d.id
      WHERE d.id = $1
      GROUP BY d.id`,
    [id],
  );
  return result.rows[0] ? mapDepartmentRow(result.rows[0]) : null;
}

export async function createDepartment(input: {
  name: string;
  description?: string | null;
  slug?: string | null;
  is_active?: boolean;
  display_order?: number | null;
}): Promise<TicketDepartment> {
  const name = String(input.name || "").trim();
  if (name.length < 2 || name.length > 80) {
    throw Object.assign(new Error("Department name must be 2–80 characters."), {
      status: 400,
    });
  }
  const slug = slugifyDepartment(input.slug || name);
  const description = input.description?.trim() ? input.description.trim().slice(0, 500) : null;
  const isActive = input.is_active !== false;
  let displayOrder = input.display_order;
  if (displayOrder == null || !Number.isFinite(Number(displayOrder))) {
    const maxRes = await query(
      "SELECT COALESCE(MAX(display_order), 0) + 10 AS next FROM support_ticket_departments",
    );
    displayOrder = Number(maxRes.rows[0]?.next ?? 10);
  }
  try {
    const result = await query(
      `INSERT INTO support_ticket_departments (slug, name, description, is_active, display_order)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [slug, name, description, isActive, displayOrder],
    );
    return mapDepartmentRow({ ...result.rows[0], ticket_count: 0 });
  } catch (err: any) {
    if (err?.code === "23505") {
      throw Object.assign(new Error("A department with that slug already exists."), {
        status: 409,
      });
    }
    throw err;
  }
}

export async function updateDepartment(
  id: string,
  input: {
    name?: string;
    description?: string | null;
    is_active?: boolean;
    display_order?: number;
  },
): Promise<TicketDepartment> {
  const existing = await getDepartmentById(id);
  if (!existing) {
    throw Object.assign(new Error("Department not found"), { status: 404 });
  }
  const name =
    input.name !== undefined ? String(input.name).trim() : existing.name;
  if (name.length < 2 || name.length > 80) {
    throw Object.assign(new Error("Department name must be 2–80 characters."), {
      status: 400,
    });
  }
  const description =
    input.description !== undefined
      ? input.description?.trim()
        ? input.description.trim().slice(0, 500)
        : null
      : existing.description;
  const isActive =
    input.is_active !== undefined ? Boolean(input.is_active) : existing.is_active;
  const displayOrder =
    input.display_order !== undefined
      ? Number(input.display_order)
      : existing.display_order;
  const result = await query(
    `UPDATE support_ticket_departments
        SET name = $1,
            description = $2,
            is_active = $3,
            display_order = $4,
            updated_at = NOW()
      WHERE id = $5
      RETURNING *`,
    [name, description, isActive, displayOrder, id],
  );
  return mapDepartmentRow({
    ...result.rows[0],
    ticket_count: existing.ticket_count ?? 0,
  });
}

export async function deleteDepartment(id: string): Promise<void> {
  const result = await query(
    "DELETE FROM support_ticket_departments WHERE id = $1 RETURNING id",
    [id],
  );
  if (result.rows.length === 0) {
    throw Object.assign(new Error("Department not found"), { status: 404 });
  }
}

export async function assertActiveDepartmentId(
  departmentId: string | null | undefined,
): Promise<string | null> {
  if (!departmentId) return null;
  const dept = await getDepartmentById(departmentId);
  if (!dept) {
    throw Object.assign(new Error("Department not found"), { status: 400 });
  }
  if (!dept.is_active) {
    throw Object.assign(new Error("That department is not accepting tickets."), {
      status: 400,
    });
  }
  return dept.id;
}

// ---------------------------------------------------------------------------
// Per-message: mark private
// ---------------------------------------------------------------------------

export function canMarkReplyPrivate(reply: {
  is_internal?: boolean | null;
  is_staff_reply?: boolean | null;
} | null | undefined): { ok: true } | { ok: false; status: number; error: string } {
  if (!reply) {
    return { ok: false, status: 404, error: "Reply not found" };
  }
  if (reply.is_internal === true) {
    return { ok: false, status: 409, error: "This message is already private." };
  }
  return { ok: true };
}

export async function markReplyPrivate(
  ticketId: string,
  replyId: string,
): Promise<Record<string, unknown>> {
  const result = await query(
    `UPDATE support_ticket_replies
        SET is_internal = TRUE
      WHERE id = $1 AND ticket_id = $2 AND is_internal = FALSE
      RETURNING id, ticket_id, message, is_staff_reply, is_internal, created_at`,
    [replyId, ticketId],
  );
  if (result.rows.length === 0) {
    const exists = await query(
      "SELECT id, is_internal FROM support_ticket_replies WHERE id = $1 AND ticket_id = $2",
      [replyId, ticketId],
    );
    if (exists.rows.length === 0) {
      throw Object.assign(new Error("Reply not found"), { status: 404 });
    }
    throw Object.assign(new Error("This message is already private."), {
      status: 409,
    });
  }
  return result.rows[0];
}

/** Unused import guard — terminal check is part of the CSAT story. */
export function isClosedForCsat(status: string | null | undefined): boolean {
  return status === "closed" && isTerminalStatus(status);
}
