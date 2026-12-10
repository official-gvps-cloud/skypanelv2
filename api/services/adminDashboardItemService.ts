/**
 * Per-staff admin cockpit items (reminders, tasks, notes).
 *
 * Stored in `admin_dashboard_items` (migration 190). List/mutate by the
 * signed-in admin's user_id. organization_id is recorded for activity logs
 * when present; it is not the list tenant key (items are personal to staff).
 */
import type { Request } from "express";
import { query } from "../lib/database.js";
import { logActivity } from "./activityLogger.js";

export const DASHBOARD_ITEM_TYPES = ["reminder", "task", "note"] as const;
export type DashboardItemType = (typeof DASHBOARD_ITEM_TYPES)[number];

export const DASHBOARD_LINK_KINDS = ["ticket", "client"] as const;
export type DashboardLinkKind = (typeof DASHBOARD_LINK_KINDS)[number];

const ITEM_TYPE_SET = new Set<string>(DASHBOARD_ITEM_TYPES);
const LINK_KIND_SET = new Set<string>(DASHBOARD_LINK_KINDS);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_TITLE_LENGTH = 160;
const MAX_BODY_LENGTH = 10_000;

export class DashboardItemError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "DashboardItemError";
    this.status = status;
  }
}

export interface DashboardItem {
  id: string;
  type: DashboardItemType;
  title: string;
  body: string | null;
  dueAt: string | null;
  linkKind: DashboardLinkKind | null;
  linkId: string | null;
  linkLabel: string | null;
  linkHref: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardLinkTicket {
  id: string;
  subject: string;
}

export interface DashboardLinkClient {
  id: string;
  name: string | null;
  email: string;
}

export interface DashboardItemList {
  items: DashboardItem[];
  tickets: DashboardLinkTicket[];
  clients: DashboardLinkClient[];
}

export interface DashboardItemCreateInput {
  type: DashboardItemType;
  title: string;
  body: string | null;
  dueAt: string | null;
  linkKind: DashboardLinkKind | null;
  linkId: string | null;
}

export interface DashboardItemPatchInput {
  title?: string;
  body?: string | null;
  dueAt?: string | null;
  linkKind?: DashboardLinkKind | null;
  linkId?: string | null;
  completed?: boolean;
}

function isItemType(value: unknown): value is DashboardItemType {
  return typeof value === "string" && ITEM_TYPE_SET.has(value);
}

function isLinkKind(value: unknown): value is DashboardLinkKind {
  return typeof value === "string" && LINK_KIND_SET.has(value);
}

function assertUserId(userId: string): void {
  if (!UUID_RE.test(userId)) {
    throw new DashboardItemError(400, "Invalid user id");
  }
}

function asString(value: unknown, fallback = ""): string {
  if (value == null) return fallback;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function asNullableString(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  if (value == null || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function trimTitle(value: unknown): string {
  if (typeof value !== "string") {
    throw new DashboardItemError(400, "Title is required");
  }
  const title = value.trim();
  if (!title) {
    throw new DashboardItemError(400, "Title is required");
  }
  if (title.length > MAX_TITLE_LENGTH) {
    throw new DashboardItemError(
      400,
      `Title must be ${MAX_TITLE_LENGTH} characters or fewer`,
    );
  }
  return title;
}

function normalizeBody(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") {
    throw new DashboardItemError(400, "Body must be a string");
  }
  const body = value.replace(/\r\n/g, "\n");
  if (body.length > MAX_BODY_LENGTH) {
    throw new DashboardItemError(
      400,
      `Body must be ${MAX_BODY_LENGTH} characters or fewer`,
    );
  }
  return body.trim() === "" ? null : body;
}

function parseDueAt(value: unknown, required: boolean): string | null {
  if (value == null || value === "") {
    if (required) {
      throw new DashboardItemError(400, "dueAt is required");
    }
    return null;
  }
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new DashboardItemError(400, "dueAt must be a valid date");
  }
  return date.toISOString();
}

function parseLink(
  kindRaw: unknown,
  idRaw: unknown,
): { linkKind: DashboardLinkKind | null; linkId: string | null } {
  const kindEmpty = kindRaw == null || kindRaw === "" || kindRaw === "none";
  const idEmpty = idRaw == null || idRaw === "";
  if (kindEmpty && idEmpty) {
    return { linkKind: null, linkId: null };
  }
  if (kindEmpty || idEmpty) {
    throw new DashboardItemError(400, "linkKind and linkId must be set together");
  }
  if (!isLinkKind(kindRaw)) {
    throw new DashboardItemError(400, "linkKind must be ticket or client");
  }
  if (typeof idRaw !== "string" || !UUID_RE.test(idRaw)) {
    throw new DashboardItemError(400, "linkId must be a UUID");
  }
  return { linkKind: kindRaw, linkId: idRaw };
}

function linkHref(
  kind: DashboardLinkKind | null,
  id: string | null,
): string | null {
  if (!kind || !id) return null;
  if (kind === "ticket") return `/admin/support`;
  return `/admin/customers/users/${id}`;
}

function mapItemRow(row: Record<string, unknown>): DashboardItem {
  const type = isItemType(row.item_type) ? row.item_type : "note";
  const linkKind = isLinkKind(row.link_kind) ? row.link_kind : null;
  const linkId = asNullableString(row.link_id);
  return {
    id: asString(row.id),
    type,
    title: asString(row.title),
    body: asNullableString(row.body),
    dueAt: asNullableString(row.due_at),
    linkKind,
    linkId,
    linkLabel: asNullableString(row.link_label),
    linkHref: linkHref(linkKind, linkId),
    completedAt: asNullableString(row.completed_at),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

const ITEM_SELECT = `
  SELECT
    i.id,
    i.item_type,
    i.title,
    i.body,
    i.due_at,
    i.link_kind,
    i.link_id,
    i.completed_at,
    i.created_at,
    i.updated_at,
    CASE
      WHEN i.link_kind = 'ticket' THEN COALESCE(st.subject, 'Ticket')
      WHEN i.link_kind = 'client' THEN COALESCE(NULLIF(cu.name, ''), cu.email, 'Client')
      ELSE NULL
    END AS link_label
  FROM admin_dashboard_items i
  LEFT JOIN support_tickets st
    ON i.link_kind = 'ticket' AND st.id = i.link_id
  LEFT JOIN users cu
    ON i.link_kind = 'client' AND cu.id = i.link_id
`;

async function assertLinkTarget(
  linkKind: DashboardLinkKind | null,
  linkId: string | null,
): Promise<void> {
  if (!linkKind || !linkId) return;
  if (linkKind === "ticket") {
    const result = await query(
      `SELECT id FROM support_tickets WHERE id = $1 AND archived_at IS NULL LIMIT 1`,
      [linkId],
    );
    if (!result.rows?.[0]) {
      throw new DashboardItemError(400, "Ticket not found");
    }
    return;
  }
  const result = await query(
    `SELECT id FROM users WHERE id = $1 AND role = 'user' LIMIT 1`,
    [linkId],
  );
  if (!result.rows?.[0]) {
    throw new DashboardItemError(400, "Client not found");
  }
}

async function getOwnedItem(
  userId: string,
  itemId: string,
): Promise<DashboardItem> {
  if (!UUID_RE.test(itemId)) {
    throw new DashboardItemError(400, "Invalid item id");
  }
  const result = await query(
    `${ITEM_SELECT} WHERE i.id = $1 AND i.user_id = $2 LIMIT 1`,
    [itemId, userId],
  );
  const row = result.rows?.[0] as Record<string, unknown> | undefined;
  if (!row) {
    throw new DashboardItemError(404, "Item not found");
  }
  return mapItemRow(row);
}

export function parseItemCreateBody(body: unknown): DashboardItemCreateInput {
  if (body == null || typeof body !== "object") {
    throw new DashboardItemError(400, "Request body must be an object");
  }
  const rec = body as Record<string, unknown>;
  if (!isItemType(rec.type)) {
    throw new DashboardItemError(400, "type must be reminder, task, or note");
  }
  const title = trimTitle(rec.title);
  const text = normalizeBody(rec.body ?? rec.content ?? null);
  const dueRequired = rec.type === "reminder";
  const dueAt = parseDueAt(rec.dueAt ?? rec.due_at, dueRequired);
  const { linkKind, linkId } = parseLink(
    rec.linkKind ?? rec.link_kind,
    rec.linkId ?? rec.link_id,
  );
  if (rec.type === "note" && (dueAt || linkKind)) {
    throw new DashboardItemError(400, "Notes cannot have a due date or link");
  }
  if (rec.type !== "reminder" && linkKind) {
    throw new DashboardItemError(400, "Only reminders can link to a ticket or client");
  }
  return {
    type: rec.type,
    title,
    body: text,
    dueAt,
    linkKind,
    linkId,
  };
}

export function parseItemPatchBody(body: unknown): DashboardItemPatchInput {
  if (body == null || typeof body !== "object") {
    throw new DashboardItemError(400, "Request body must be an object");
  }
  const rec = body as Record<string, unknown>;
  const patch: DashboardItemPatchInput = {};
  if (rec.title !== undefined) {
    patch.title = trimTitle(rec.title);
  }
  if (rec.body !== undefined || rec.content !== undefined) {
    patch.body = normalizeBody(rec.body ?? rec.content);
  }
  if (rec.dueAt !== undefined || rec.due_at !== undefined) {
    patch.dueAt = parseDueAt(rec.dueAt ?? rec.due_at, false);
  }
  if (
    rec.linkKind !== undefined ||
    rec.link_kind !== undefined ||
    rec.linkId !== undefined ||
    rec.link_id !== undefined
  ) {
    const parsed = parseLink(
      rec.linkKind ?? rec.link_kind,
      rec.linkId ?? rec.link_id,
    );
    patch.linkKind = parsed.linkKind;
    patch.linkId = parsed.linkId;
  }
  if (rec.completed !== undefined) {
    if (typeof rec.completed !== "boolean") {
      throw new DashboardItemError(400, "completed must be a boolean");
    }
    patch.completed = rec.completed;
  }
  if (Object.keys(patch).length === 0) {
    throw new DashboardItemError(400, "No fields to update");
  }
  return patch;
}

export async function countOpenReminders(userId: string): Promise<number> {
  assertUserId(userId);
  const result = await query(
    `SELECT COUNT(*)::int AS total
     FROM admin_dashboard_items
     WHERE user_id = $1
       AND item_type = 'reminder'
       AND completed_at IS NULL`,
    [userId],
  );
  return asNumber(result.rows?.[0]?.total);
}

export async function listDashboardItems(
  userId: string,
  type?: DashboardItemType,
): Promise<DashboardItemList> {
  assertUserId(userId);
  if (type !== undefined && !isItemType(type)) {
    throw new DashboardItemError(400, "type must be reminder, task, or note");
  }

  const params: unknown[] = [userId];
  let typeSql = "";
  if (type) {
    params.push(type);
    typeSql = `AND i.item_type = $${params.length}`;
  }

  const [itemsResult, ticketsResult, clientsResult] = await Promise.all([
    query(
      `${ITEM_SELECT}
       WHERE i.user_id = $1
         ${typeSql}
         AND (i.item_type = 'note' OR i.completed_at IS NULL)
       ORDER BY
         CASE i.item_type WHEN 'reminder' THEN 0 WHEN 'task' THEN 1 ELSE 2 END,
         i.due_at ASC NULLS LAST,
         i.updated_at DESC
       LIMIT 100`,
      params,
    ),
    query(
      `SELECT id, subject
       FROM support_tickets
       WHERE archived_at IS NULL
         AND status IN ('open', 'in_progress')
       ORDER BY created_at DESC
       LIMIT 25`,
    ),
    query(
      `SELECT u.id, u.name, u.email
       FROM users u
       LEFT JOIN LATERAL (
         SELECT s.last_active_at
           FROM user_sessions s
          WHERE s.user_id = u.id
            AND s.revoked_at IS NULL
          ORDER BY s.last_active_at DESC
          LIMIT 1
       ) sess ON TRUE
       WHERE u.role = 'user'
       ORDER BY sess.last_active_at DESC NULLS LAST, u.created_at DESC
       LIMIT 25`,
    ),
  ]);

  return {
    items: (itemsResult.rows || []).map((row: Record<string, unknown>) =>
      mapItemRow(row),
    ),
    tickets: (ticketsResult.rows || []).map((row: Record<string, unknown>) => ({
      id: asString(row.id),
      subject: asString(row.subject),
    })),
    clients: (clientsResult.rows || []).map((row: Record<string, unknown>) => ({
      id: asString(row.id),
      name: asNullableString(row.name),
      email: asString(row.email),
    })),
  };
}

export async function createDashboardItem(options: {
  userId: string;
  organizationId?: string | null;
  actorEmail?: string | null;
  input: DashboardItemCreateInput;
  req?: Request;
}): Promise<DashboardItem> {
  const { userId, organizationId, actorEmail, input, req } = options;
  assertUserId(userId);
  await assertLinkTarget(input.linkKind, input.linkId);

  const inserted = await query(
    `INSERT INTO admin_dashboard_items (
       user_id, organization_id, item_type, title, body, due_at, link_kind, link_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      userId,
      organizationId ?? null,
      input.type,
      input.title,
      input.body,
      input.dueAt,
      input.linkKind,
      input.linkId,
    ],
  );
  const id = asString(inserted.rows?.[0]?.id);
  if (!id) {
    throw new DashboardItemError(500, "Failed to create item");
  }

  const item = await getOwnedItem(userId, id);

  await logActivity(
    {
      userId,
      organizationId: organizationId ?? null,
      eventType: "admin.dashboard_item.created",
      entityType: "admin_dashboard_item",
      entityId: item.id,
      message: `${actorEmail || "Admin"} created a dashboard ${item.type}: ${item.title}`,
      status: "success",
      metadata: {
        type: item.type,
        dueAt: item.dueAt,
        linkKind: item.linkKind,
        linkId: item.linkId,
      },
    },
    req,
  );

  return item;
}

export async function updateDashboardItem(options: {
  userId: string;
  itemId: string;
  organizationId?: string | null;
  actorEmail?: string | null;
  patch: DashboardItemPatchInput;
  req?: Request;
}): Promise<DashboardItem> {
  const { userId, itemId, organizationId, actorEmail, patch, req } = options;
  assertUserId(userId);
  const current = await getOwnedItem(userId, itemId);

  if (current.type === "note" && patch.completed !== undefined) {
    throw new DashboardItemError(400, "Notes cannot be completed");
  }
  if (current.type === "note" && (patch.dueAt !== undefined || patch.linkKind !== undefined)) {
    throw new DashboardItemError(400, "Notes cannot have a due date or link");
  }
  if (current.type !== "reminder" && patch.linkKind) {
    throw new DashboardItemError(400, "Only reminders can link to a ticket or client");
  }
  if (current.type === "reminder" && patch.dueAt === null) {
    throw new DashboardItemError(400, "dueAt is required");
  }

  const nextLinkKind =
    patch.linkKind !== undefined ? patch.linkKind : current.linkKind;
  const nextLinkId = patch.linkId !== undefined ? patch.linkId : current.linkId;
  await assertLinkTarget(nextLinkKind, nextLinkId);

  const sets: string[] = ["updated_at = NOW()"];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    sets.push(`${sql} = $${params.length}`);
  };

  if (patch.title !== undefined) add("title", patch.title);
  if (patch.body !== undefined) add("body", patch.body);
  if (patch.dueAt !== undefined) add("due_at", patch.dueAt);
  if (patch.linkKind !== undefined) {
    add("link_kind", patch.linkKind);
    add("link_id", patch.linkId ?? null);
  }
  if (patch.completed === true) add("completed_at", new Date().toISOString());
  if (patch.completed === false) add("completed_at", null);

  params.push(itemId, userId);
  await query(
    `UPDATE admin_dashboard_items
     SET ${sets.join(", ")}
     WHERE id = $${params.length - 1} AND user_id = $${params.length}`,
    params,
  );

  const item = await getOwnedItem(userId, itemId);
  const eventType =
    patch.completed === true
      ? "admin.dashboard_item.completed"
      : "admin.dashboard_item.updated";

  await logActivity(
    {
      userId,
      organizationId: organizationId ?? null,
      eventType,
      entityType: "admin_dashboard_item",
      entityId: item.id,
      message: `${actorEmail || "Admin"} ${
        patch.completed === true ? "completed" : "updated"
      } a dashboard ${item.type}: ${item.title}`,
      status: "success",
      metadata: {
        type: item.type,
        completed: patch.completed ?? null,
      },
    },
    req,
  );

  return item;
}

export async function deleteDashboardItem(options: {
  userId: string;
  itemId: string;
  organizationId?: string | null;
  actorEmail?: string | null;
  req?: Request;
}): Promise<void> {
  const { userId, itemId, organizationId, actorEmail, req } = options;
  assertUserId(userId);
  const current = await getOwnedItem(userId, itemId);
  await query(
    `DELETE FROM admin_dashboard_items WHERE id = $1 AND user_id = $2`,
    [itemId, userId],
  );
  await logActivity(
    {
      userId,
      organizationId: organizationId ?? null,
      eventType: "admin.dashboard_item.deleted",
      entityType: "admin_dashboard_item",
      entityId: current.id,
      message: `${actorEmail || "Admin"} deleted a dashboard ${current.type}: ${current.title}`,
      status: "info",
      metadata: { type: current.type },
    },
    req,
  );
}
