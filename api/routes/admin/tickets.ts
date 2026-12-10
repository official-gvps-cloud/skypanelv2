import express, { type Request, type Response, type NextFunction } from "express";
import { body, param, validationResult } from "express-validator";
import { config } from "../../config/index.js";
import fs from "fs";
import { authenticateToken, type AuthenticatedRequest } from "../../middleware/auth.js";
import { requireAdmin } from "../../middleware/auth.js";
import { authenticateSSE } from "../../middleware/sseAuth.js";
import { query } from "../../lib/database.js";
import { logActivity } from "../../services/activityLogger.js";
import { tokenBlacklistService } from "../../services/tokenBlacklistService.js";
import { ticketNotificationService } from "../../services/ticketNotificationService.js";
import { AUTH_COOKIE_NAME } from "../../lib/authCookies.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  resolveTicketAttachmentPath,
  adminAttachmentUpload,
  sanitizeFileNameForHeader,
  resolveAttachmentDisposition,
} from "../../lib/ticketAttachmentConfig.js";
import {
  allowedTransitionsFrom,
  buildStatusTransitionSql,
  computeTicketDueBy,
  isAllowedTransition,
  shouldRecomputeDueBy,
  type SupportTicketStatus,
} from "../../lib/ticketLifecycle.js";
import {
  buildTicketListQuery,
  parseTicketPagination,
} from "../../lib/ticketFilters.js";
import {
  AVG_FIRST_RESPONSE_SQL,
  appendGuestReturnLink,
  assertActiveDepartmentId,
  createDepartment,
  deleteDepartment,
  ensureGuestAccessToken,
  listDepartments,
  mapAvgFirstResponseRow,
  markReplyPrivate,
  stripGuestAccessSecret,
  updateDepartment,
} from "../../services/supportDeskService.js";

const router = express.Router();

const isMissingTableError = (err: any): boolean => {
  const msg = (err?.message || "").toLowerCase();
  return (
    msg.includes("could not find the table") ||
    (msg.includes("relation") && msg.includes("does not exist")) ||
    msg.includes("schema cache")
  );
};

const DEPARTMENT_SELECT = `dept.name AS department_name, dept.slug AS department_slug`;
const DEPARTMENT_JOIN = `LEFT JOIN support_ticket_departments dept ON dept.id = st.department_id`;

const mapListedTicketRow = (row: any) => {
  const {
    creator_id,
    creator_name,
    creator_email,
    assigned_to_name,
    assigned_to_email,
    ...ticketFields
  } = row;

  const ticket = stripGuestAccessSecret(
    {
      ...ticketFields,
      creator: creator_id
        ? {
            id: creator_id,
            name: creator_name ?? null,
            email: creator_email ?? null,
            displayName: creator_name || creator_email || row.created_by,
          }
        : undefined,
      assignee: ticketFields.assigned_to
        ? {
            id: ticketFields.assigned_to,
            name: assigned_to_name ?? null,
            email: assigned_to_email ?? null,
          }
        : undefined,
    },
    { includeUrl: true },
  );

  return ticket;
};

// ---------------------------------------------------------------------------
// Attachments: local disk storage, admin-side only (no customer-facing
// upload path). Same convention as blog cover images / documentation
// attachments (api/routes/admin/blog.ts): UPLOAD_PATH/<feature>/, random
// UUID filename on disk, original name + mime/size kept in the DB row.
// ponytail: local disk, not S3/object storage -- upgrade to a
// storage-service abstraction if multi-instance/horizontal deploy ever
// needs shared attachment storage.
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// List tickets: server-side pagination + filtering (status, priority,
// category, assigned_to, escalated, archived, search) + sort.
// ---------------------------------------------------------------------------
router.get(
  "/tickets",
  authenticateToken,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        page = "1",
        limit = "20",
        status,
        priority,
        category,
        assigned_to,
        escalated,
        archived = "false",
        search,
        sort = "created_at_desc",
        department_id,
      } = req.query as Record<string, string | undefined>;

      const {
        page: pageNum,
        limit: limitNum,
        offset,
      } = parseTicketPagination(page, limit);

      // Admin queue is cross-organization by design, so there is no scoping
      // clause to seed -- filters/sort come from the shared builder that the
      // customer list also uses.
      const { where, params, orderBy, nextPlaceholder: idx } =
        buildTicketListQuery(
          { status, priority, category, search, sort, assigned_to, escalated, archived, department_id },
          [],
          [],
          { currentUserId: req.user!.id, includeAdminFilters: true },
        );

      const countResult = await query(
        `SELECT COUNT(*) AS total,
                ${AVG_FIRST_RESPONSE_SQL}
           FROM support_tickets st
           LEFT JOIN users u ON u.id = st.created_by
           LEFT JOIN organizations org ON org.id = st.organization_id
          WHERE ${where}`,
        params,
      );
      const total = parseInt(countResult.rows[0]?.total || "0", 10);
      const metrics = mapAvgFirstResponseRow(countResult.rows[0]);

      const result = await query(
        `SELECT
           st.*,
           u.id AS creator_id,
           u.name AS creator_name,
           u.email AS creator_email,
           org.name AS organization_name,
           org.slug AS organization_slug,
           assignee.name AS assigned_to_name,
           assignee.email AS assigned_to_email,
           COALESCE(vi.label, st.vps_label_snapshot) as vps_label,
           COALESCE(hs.status = 'active', false) AS hosting_subscription_is_active,
           COALESCE(hp.is_active, false) AS hosting_plan_is_active,
           COALESCE(st.hosting_domain_snapshot, hs.domain) AS hosting_domain,
           COALESCE(st.hosting_plan_name_snapshot, hp.name) AS hosting_plan_name,
           COALESCE(ps.label, st.platform_server_label_snapshot) AS platform_server_label,
           COALESCE(ps.ipv4::text, st.platform_server_ipv4_snapshot::text) AS platform_server_ipv4,
           COALESCE(st.platform_plan_name_snapshot, pp.name) AS platform_plan_name,
           ${DEPARTMENT_SELECT}
          FROM support_tickets st
          LEFT JOIN users u ON u.id = st.created_by
          LEFT JOIN organizations org ON org.id = st.organization_id
          LEFT JOIN users assignee ON assignee.id = st.assigned_to
          LEFT JOIN vps_instances vi ON st.vps_id = vi.id
          LEFT JOIN hosting_subscriptions hs ON st.hosting_subscription_id = hs.id
          LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
          LEFT JOIN platform_servers ps ON st.platform_server_id = ps.id
          LEFT JOIN platform_plans pp ON pp.id = ps.plan_id
          ${DEPARTMENT_JOIN}
         WHERE ${where}
         ORDER BY ${orderBy}
         LIMIT $${idx} OFFSET $${idx + 1}`,
        [...params, limitNum, offset],
      );

      res.json({
        tickets: (result.rows || []).map(mapListedTicketRow),
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.max(1, Math.ceil(total / limitNum)),
        },
        metrics,
      });
    } catch (err: any) {
      console.error("Admin tickets list error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch tickets" });
    }
  },
);

// ---------------------------------------------------------------------------
// Canned responses / macros -- flat list, literal-text insertion only.
// Must be registered before "/tickets/:id" below: Express matches routes in
// registration order regardless of literal vs. ":param" segments, so a GET
// to "/tickets/macros" would otherwise be swallowed by "/tickets/:id" (with
// id = "macros"), fail isUUID() validation, and 400.
// ---------------------------------------------------------------------------
router.get(
  "/tickets/macros",
  authenticateToken,
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const result = await query(
        `SELECT m.*, u.name AS created_by_name
           FROM support_ticket_macros m
           LEFT JOIN users u ON u.id = m.created_by
          ORDER BY m.title ASC`,
      );
      res.json({ macros: result.rows || [] });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({ macros: [] });
      }
      console.error("Admin ticket macros list error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch macros" });
    }
  },
);

router.post(
  "/tickets/macros",
  authenticateToken,
  requireAdmin,
  [
    body("title").isLength({ min: 1 }).withMessage("Title is required"),
    body("body").isLength({ min: 1 }).withMessage("Body is required"),
    body("category").optional({ values: "falsy" }).isString(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { title, body: macroBody, category } = req.body as {
        title: string;
        body: string;
        category?: string;
      };
      const result = await query(
        `INSERT INTO support_ticket_macros (title, body, category, created_by)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [title.trim(), macroBody, category?.trim() || null, req.user!.id],
      );
      await logActivity(
        {
          userId: req.user!.id,
          organizationId: null,
          eventType: "ticket_macro_created",
          entityType: "support_ticket_macro",
          entityId: result.rows[0].id,
          message: `Created ticket macro "${title.trim()}"`,
          status: "success",
          suppressNotification: true,
        },
        req,
      );
      res.status(201).json({ macro: result.rows[0] });
    } catch (err: any) {
      console.error("Admin ticket macro create error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to create macro" });
    }
  },
);

router.put(
  "/tickets/macros/:macroId",
  authenticateToken,
  requireAdmin,
  [
    param("macroId").isUUID().withMessage("Invalid macro id"),
    body("title").optional().isLength({ min: 1 }),
    body("body").optional().isLength({ min: 1 }),
    body("category").optional({ nullable: true }).isString(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { macroId } = req.params;
      const { title, body: macroBody, category } = req.body as {
        title?: string;
        body?: string;
        category?: string | null;
      };

      const updateFields: string[] = [];
      const values: any[] = [];
      let idx = 1;
      if (title !== undefined) {
        updateFields.push(`title = $${idx++}`);
        values.push(title.trim());
      }
      if (macroBody !== undefined) {
        updateFields.push(`body = $${idx++}`);
        values.push(macroBody);
      }
      if (category !== undefined) {
        updateFields.push(`category = $${idx++}`);
        values.push(category?.trim() || null);
      }
      if (updateFields.length === 0) {
        res.status(400).json({ error: "No fields to update" });
        return;
      }
      updateFields.push(`updated_at = NOW()`);
      values.push(macroId);

      const result = await query(
        `UPDATE support_ticket_macros SET ${updateFields.join(", ")} WHERE id = $${idx} RETURNING *`,
        values,
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Macro not found" });
        return;
      }
      res.json({ macro: result.rows[0] });
    } catch (err: any) {
      console.error("Admin ticket macro update error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update macro" });
    }
  },
);

router.delete(
  "/tickets/macros/:macroId",
  authenticateToken,
  requireAdmin,
  [param("macroId").isUUID().withMessage("Invalid macro id")],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { macroId } = req.params;
      const result = await query(
        "DELETE FROM support_ticket_macros WHERE id = $1 RETURNING id",
        [macroId],
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Macro not found" });
        return;
      }
      res.status(204).send();
    } catch (err: any) {
      console.error("Admin ticket macro delete error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to delete macro" });
    }
  },
);

// ---------------------------------------------------------------------------
// Departments — registered before "/tickets/:id" so "departments" is not
// swallowed as a UUID param (same reason macros live above the detail route).
// ---------------------------------------------------------------------------
router.get(
  "/tickets/departments",
  authenticateToken,
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const departments = await listDepartments({ includeInactive: true });
      res.json({ departments });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({ departments: [] });
      }
      console.error("Admin ticket departments list error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to fetch departments",
      });
    }
  },
);

router.post(
  "/tickets/departments",
  authenticateToken,
  requireAdmin,
  [
    body("name").isLength({ min: 2, max: 80 }).withMessage("Name is required"),
    body("description").optional({ values: "falsy" }).isString().isLength({ max: 500 }),
    body("slug").optional({ values: "falsy" }).isString().isLength({ max: 64 }),
    body("is_active").optional().isBoolean(),
    body("display_order").optional().isInt(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          error: "Validation failed",
          errors: errors.array(),
          code: "VALIDATION_ERROR",
          timestamp: new Date().toISOString(),
        });
        return;
      }
      const department = await createDepartment(req.body);
      await logActivity(
        {
          userId: req.user!.id,
          eventType: "support.department_created",
          entityType: "support_ticket_department",
          entityId: department.id,
          message: `Created support department "${department.name}"`,
          status: "success",
          metadata: { slug: department.slug },
        },
        req,
      );
      res.status(201).json({ department });
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Admin ticket department create error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to create department",
      });
    }
  },
);

router.put(
  "/tickets/departments/:departmentId",
  authenticateToken,
  requireAdmin,
  [
    param("departmentId").isUUID().withMessage("Invalid department id"),
    body("name").optional().isLength({ min: 2, max: 80 }),
    body("description").optional({ values: "null" }).isString().isLength({ max: 500 }),
    body("is_active").optional().isBoolean(),
    body("display_order").optional().isInt(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          error: "Validation failed",
          errors: errors.array(),
          code: "VALIDATION_ERROR",
          timestamp: new Date().toISOString(),
        });
        return;
      }
      const department = await updateDepartment(req.params.departmentId, req.body);
      await logActivity(
        {
          userId: req.user!.id,
          eventType: "support.department_updated",
          entityType: "support_ticket_department",
          entityId: department.id,
          message: `Updated support department "${department.name}"`,
          status: "success",
        },
        req,
      );
      res.json({ department });
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Admin ticket department update error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to update department",
      });
    }
  },
);

router.delete(
  "/tickets/departments/:departmentId",
  authenticateToken,
  requireAdmin,
  [param("departmentId").isUUID().withMessage("Invalid department id")],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          error: "Validation failed",
          errors: errors.array(),
          code: "VALIDATION_ERROR",
          timestamp: new Date().toISOString(),
        });
        return;
      }
      await deleteDepartment(req.params.departmentId);
      await logActivity(
        {
          userId: req.user!.id,
          eventType: "support.department_deleted",
          entityType: "support_ticket_department",
          entityId: req.params.departmentId,
          message: "Deleted a support department",
          status: "success",
        },
        req,
      );
      res.status(204).send();
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Admin ticket department delete error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to delete department",
      });
    }
  },
);

// ---------------------------------------------------------------------------
// Single ticket (same joins as list) — deep links / closed tickets out of
// the active inbox filter still need full VPS + hosting context.
// ---------------------------------------------------------------------------
router.get(
  "/tickets/:id",
  authenticateToken,
  requireAdmin,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id } = req.params;
      const result = await query(
        `SELECT
           st.*,
           u.id AS creator_id,
           u.name AS creator_name,
           u.email AS creator_email,
           org.name AS organization_name,
           org.slug AS organization_slug,
           assignee.name AS assigned_to_name,
           assignee.email AS assigned_to_email,
           COALESCE(vi.label, st.vps_label_snapshot) as vps_label,
           COALESCE(hs.status = 'active', false) AS hosting_subscription_is_active,
           COALESCE(hp.is_active, false) AS hosting_plan_is_active,
           COALESCE(st.hosting_domain_snapshot, hs.domain) AS hosting_domain,
           COALESCE(st.hosting_plan_name_snapshot, hp.name) AS hosting_plan_name,
           COALESCE(ps.label, st.platform_server_label_snapshot) AS platform_server_label,
           COALESCE(ps.ipv4::text, st.platform_server_ipv4_snapshot::text) AS platform_server_ipv4,
           COALESCE(st.platform_plan_name_snapshot, pp.name) AS platform_plan_name,
           ${DEPARTMENT_SELECT}
          FROM support_tickets st
          LEFT JOIN users u ON u.id = st.created_by
          LEFT JOIN organizations org ON org.id = st.organization_id
          LEFT JOIN users assignee ON assignee.id = st.assigned_to
          LEFT JOIN vps_instances vi ON st.vps_id = vi.id
          LEFT JOIN hosting_subscriptions hs ON st.hosting_subscription_id = hs.id
          LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
          LEFT JOIN platform_servers ps ON st.platform_server_id = ps.id
          LEFT JOIN platform_plans pp ON pp.id = ps.plan_id
          ${DEPARTMENT_JOIN}
         WHERE st.id = $1`,
        [id],
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      res.json({ ticket: mapListedTicketRow(result.rows[0]) });
    } catch (err: any) {
      console.error("Admin ticket get error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to fetch ticket",
      });
    }
  },
);

// Members of a ticket's own organization, for the "Assign to" dropdown.
// Kept here (rather than admin/organizations.ts, owned by a different
// rebuild section) since it exists purely to serve this ticket UI.
router.get(
  "/tickets/:id/assignable-members",
  authenticateToken,
  requireAdmin,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id } = req.params;
      const ticketRes = await query(
        "SELECT organization_id FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const result = await query(
        `SELECT u.id AS "userId", u.name AS "userName", u.email AS "userEmail"
           FROM organization_members om
           JOIN users u ON u.id = om.user_id
          WHERE om.organization_id = $1
          ORDER BY LOWER(COALESCE(u.name, u.email, ''))`,
        [ticketRes.rows[0].organization_id],
      );
      res.json({ members: result.rows || [] });
    } catch (err: any) {
      console.error("Admin ticket assignable-members error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch assignable members" });
    }
  },
);

// ---------------------------------------------------------------------------
// Bulk operations -- POST (not PATCH) so these literal paths never compete
// with the dynamic "/tickets/:id" PATCH route below for the same method.
// ---------------------------------------------------------------------------
router.post(
  "/tickets/bulk-status",
  authenticateToken,
  requireAdmin,
  [
    body("ticketIds").isArray({ min: 1 }).withMessage("ticketIds must be a non-empty array"),
    body("ticketIds.*").isUUID().withMessage("Each ticketId must be a valid UUID"),
    body("status")
      .isIn(["open", "in_progress", "resolved", "closed"])
      .withMessage("Invalid status"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { ticketIds, status }: { ticketIds: string[]; status: SupportTicketStatus } = req.body;

      const updated: { id: string; subject: string }[] = [];
      const skipped: { id: string; reason: string }[] = [];

      for (const ticketId of ticketIds) {
        const ticketRes = await query(
          "SELECT id, status, priority, subject, created_by, organization_id FROM support_tickets WHERE id = $1",
          [ticketId],
        );
        if (ticketRes.rows.length === 0) {
          skipped.push({ id: ticketId, reason: "Ticket not found" });
          continue;
        }
        const ticket = ticketRes.rows[0];
        const currentStatus = ticket.status as SupportTicketStatus;
        if (!isAllowedTransition(currentStatus, status)) {
          skipped.push({
            id: ticketId,
            reason: `Cannot transition from ${currentStatus} to ${status}`,
          });
          continue;
        }

        const transition = buildStatusTransitionSql({
          nextStatus: status,
          currentStatus,
          priority: ticket.priority,
        });
        await query(
          `UPDATE support_tickets SET ${transition.setSql} WHERE id = $${transition.nextPlaceholder}`,
          [...transition.params, ticketId],
        );
        updated.push({ id: ticketId, subject: ticket.subject });
      }

      if (updated.length > 0) {
        await logActivity(
          {
            userId: req.user!.id,
            organizationId: null,
            eventType: "tickets_bulk_status_updated",
            entityType: "support_ticket",
            entityId: updated.map((t) => t.id).join(","),
            message: `Bulk updated ${updated.length} ticket(s) to status "${status}"`,
            status: "success",
            metadata: { status, updated_count: updated.length, skipped_count: skipped.length },
          },
          req,
        );
      }

      res.json({ updated, skipped });
    } catch (err: any) {
      console.error("Admin bulk ticket status error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to bulk update ticket status" });
    }
  },
);

router.post(
  "/tickets/bulk-assign",
  authenticateToken,
  requireAdmin,
  [
    body("ticketIds").isArray({ min: 1 }).withMessage("ticketIds must be a non-empty array"),
    body("ticketIds.*").isUUID().withMessage("Each ticketId must be a valid UUID"),
    body("assigned_to").optional({ nullable: true }).isUUID().withMessage("Invalid user id"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { ticketIds, assigned_to }: { ticketIds: string[]; assigned_to?: string | null } = req.body;

      const updated: { id: string; subject: string }[] = [];
      const skipped: { id: string; reason: string }[] = [];

      for (const ticketId of ticketIds) {
        const ticketRes = await query(
          "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1",
          [ticketId],
        );
        if (ticketRes.rows.length === 0) {
          skipped.push({ id: ticketId, reason: "Ticket not found" });
          continue;
        }
        const ticket = ticketRes.rows[0];

        if (assigned_to) {
          const memberRes = await query(
            `SELECT 1 FROM organization_members WHERE user_id = $1 AND organization_id = $2`,
            [assigned_to, ticket.organization_id],
          );
          if (memberRes.rows.length === 0) {
            skipped.push({
              id: ticketId,
              reason: "Assignee is not a member of this ticket's organization",
            });
            continue;
          }
        }

        await query(
          "UPDATE support_tickets SET assigned_to = $1, updated_at = NOW() WHERE id = $2",
          [assigned_to || null, ticketId],
        );
        updated.push({ id: ticketId, subject: ticket.subject });
      }

      if (updated.length > 0) {
        await logActivity(
          {
            userId: req.user!.id,
            organizationId: null,
            eventType: "tickets_bulk_assigned",
            entityType: "support_ticket",
            entityId: updated.map((t) => t.id).join(","),
            message: assigned_to
              ? `Bulk assigned ${updated.length} ticket(s)`
              : `Bulk unassigned ${updated.length} ticket(s)`,
            status: "success",
            metadata: { assigned_to: assigned_to || null, updated_count: updated.length, skipped_count: skipped.length },
          },
          req,
        );
      }

      res.json({ updated, skipped });
    } catch (err: any) {
      console.error("Admin bulk ticket assign error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to bulk assign tickets" });
    }
  },
);

// ---------------------------------------------------------------------------
// Priority / category -- editable after creation (admin only).
// ---------------------------------------------------------------------------
router.patch(
  "/tickets/:id",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("priority")
      .optional()
      .isIn(["low", "medium", "high", "urgent"])
      .withMessage("Invalid priority"),
    body("category")
      .optional()
      .isString()
      .trim()
      .isLength({ min: 2 })
      .withMessage("Invalid category"),
    body("department_id")
      .optional({ values: "null" })
      .custom((value) => value === null || value === "" || (typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)))
      .withMessage("Invalid department id"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { priority, category, department_id } = req.body as {
        priority?: string;
        category?: string;
        department_id?: string | null;
      };

      if (priority === undefined && category === undefined && department_id === undefined) {
        res.status(400).json({ error: "At least one of priority, category, or department_id is required" });
        return;
      }

      const ticketRes = await query(
        "SELECT id, subject, created_by, organization_id, status, priority, category, department_id FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const ticket = ticketRes.rows[0];

      const updateFields: string[] = [];
      const values: any[] = [];
      let idx = 1;
      if (priority !== undefined) {
        updateFields.push(`priority = $${idx++}`);
        values.push(priority);
      }
      if (category !== undefined) {
        updateFields.push(`category = $${idx++}`);
        values.push(category);
      }
      if (department_id !== undefined) {
        const resolved =
          department_id === null || department_id === ""
            ? null
            : await assertActiveDepartmentId(department_id);
        updateFields.push(`department_id = $${idx++}`);
        values.push(resolved);
      }
      // The SLA target is derived from priority, so re-target it when priority
      // changes on a ticket that is still being worked. Without this, escalating
      // low -> urgent left the original 96h target in place.
      if (shouldRecomputeDueBy(ticket.priority, priority, ticket.status)) {
        updateFields.push(`due_by = $${idx++}::timestamptz`);
        values.push(computeTicketDueBy(priority!));
      }
      updateFields.push(`updated_at = NOW()`);
      values.push(id);

      const result = await query(
        `UPDATE support_tickets SET ${updateFields.join(", ")} WHERE id = $${idx} RETURNING *`,
        values,
      );

      await logActivity(
        {
          userId: ticket.created_by,
          organizationId: ticket.organization_id,
          eventType: "ticket_reply",
          entityType: "support_ticket",
          entityId: id,
          message: `Ticket "${ticket.subject}" details were updated by support`,
          status: "info",
          metadata: {
            ticket_id: id,
            previous_priority: ticket.priority,
            previous_category: ticket.category,
            previous_department_id: ticket.department_id,
            new_priority: priority ?? ticket.priority,
            new_category: category ?? ticket.category,
            new_department_id:
              department_id === undefined ? ticket.department_id : department_id,
            updated_by: req.user!.id,
          },
        },
        req,
      );

      res.json({ ticket: stripGuestAccessSecret(result.rows[0], { includeUrl: true }) });
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Admin ticket fields update error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update ticket" });
    }
  },
);

router.patch(
  "/tickets/:id/status",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("status")
      .isIn(["open", "in_progress", "resolved", "closed"])
      .withMessage("Invalid status"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { status } = req.body as { status: SupportTicketStatus };
      const adminUserId = (req as any).user?.id as string | undefined;

      const ticketRes = await query(
        "SELECT id, status, priority, created_by, organization_id, subject FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const existingTicket = ticketRes.rows[0];
      const requestedStatus = status;
      const currentStatus = existingTicket.status as SupportTicketStatus;

      // Re-saving the same status is a no-op success, not an error --
      // isAllowedTransition treats an unchanged status as always valid.
      if (!isAllowedTransition(currentStatus, requestedStatus)) {
        res.status(400).json({
          error: `Invalid status transition from ${currentStatus} to ${requestedStatus}. Allowed transitions: ${allowedTransitionsFrom(currentStatus).join(", ")}`,
        });
        return;
      }

      const nextStatus = requestedStatus;

      // Completion/reopen bookkeeping (resolved_at, closed_at, reopen_count and
      // a fresh due_by on reopen) lives in the shared lifecycle builder so this
      // route and the customer route can never drift apart again.
      const transition = buildStatusTransitionSql({
        nextStatus,
        currentStatus,
        priority: existingTicket.priority,
      });
      const result = await query(
        `UPDATE support_tickets SET ${transition.setSql}
          WHERE id = $${transition.nextPlaceholder}
         RETURNING *`,
        [...transition.params, id],
      );

      if (result.rows.length === 0) {
        throw new Error("Failed to update ticket status");
      }

      if (requestedStatus !== currentStatus) {
        const statusNotification = {
          type: "ticket_status_change",
          ticket_id: id,
          new_status: nextStatus,
        };
        try {
          await query('SELECT pg_notify($1, $2)', ['ticket_updates', JSON.stringify(statusNotification)]);
        } catch (notifyErr) {
          console.warn('[Admin] Ticket NOTIFY failed for ticket %s:', id, notifyErr);
        }

        const userMessageByStatus: Record<
          string,
          { message: string; status: "success" | "warning" | "error" | "info" }
        > = {
          in_progress: {
            message: `Support is now working on your ticket: "${existingTicket.subject}"`,
            status: "info",
          },
          open: {
            message:
              currentStatus === "closed" || currentStatus === "resolved"
                ? `Your ticket was re-opened by support: "${existingTicket.subject}"`
                : `Your ticket was moved back to open by support: "${existingTicket.subject}"`,
            status: "info",
          },
          resolved: {
            message: `Your ticket was marked as resolved: "${existingTicket.subject}"`,
            status: "success",
          },
          closed: {
            message: `Your ticket was closed by support: "${existingTicket.subject}"`,
            status: "warning",
          },
        };

        const userStatusUpdate = userMessageByStatus[requestedStatus];
        if (userStatusUpdate) {
          await logActivity(
            {
              userId: existingTicket.created_by,
              organizationId: existingTicket.organization_id,
              eventType: "ticket_reply",
              entityType: "support_ticket",
              entityId: id,
              message: userStatusUpdate.message,
              status: userStatusUpdate.status,
              metadata: {
                ticket_id: id,
                ticket_subject: existingTicket.subject,
                is_status_update: true,
                old_status: existingTicket.status,
                requested_status: requestedStatus,
                new_status: nextStatus,
                updated_by: adminUserId || null,
              },
            },
            req,
          );
        }
      }

      res.json({ ticket: result.rows[0] });
    } catch (err: any) {
      console.error("Admin ticket status update error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to update ticket status",
      });
    }
  },
);

// ---------------------------------------------------------------------------
// Escalation flag -- distinct from priority, a simple toggle.
// ---------------------------------------------------------------------------
router.patch(
  "/tickets/:id/escalate",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("escalated").isBoolean().withMessage("escalated must be a boolean"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id } = req.params;
      const { escalated } = req.body as { escalated: boolean };

      const ticketRes = await query(
        "SELECT id, subject, created_by, organization_id FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const ticket = ticketRes.rows[0];

      const result = await query(
        `UPDATE support_tickets
            SET escalated = $1,
                escalated_at = CASE WHEN $1 THEN COALESCE(escalated_at, NOW()) ELSE NULL END,
                updated_at = NOW()
          WHERE id = $2
         RETURNING *`,
        [escalated, id],
      );

      await logActivity(
        {
          userId: req.user!.id,
          organizationId: ticket.organization_id,
          eventType: escalated ? "ticket_escalated" : "ticket_unescalated",
          entityType: "support_ticket",
          entityId: id,
          message: `Ticket "${ticket.subject}" was ${escalated ? "escalated" : "un-escalated"}`,
          status: escalated ? "warning" : "info",
          suppressNotification: true,
        },
        req,
      );

      res.json({ ticket: result.rows[0] });
    } catch (err: any) {
      console.error("Admin ticket escalate error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update escalation" });
    }
  },
);

// ---------------------------------------------------------------------------
// Archive / unarchive -- soft-delete, the new default "remove from view".
// Hard DELETE below remains for real cleanup.
// ---------------------------------------------------------------------------
router.patch(
  "/tickets/:id/archive",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("archived").isBoolean().withMessage("archived must be a boolean"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id } = req.params;
      const { archived } = req.body as { archived: boolean };

      const ticketRes = await query(
        "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const ticket = ticketRes.rows[0];

      const result = await query(
        `UPDATE support_tickets
            SET archived_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
                updated_at = NOW()
          WHERE id = $2
         RETURNING *`,
        [archived, id],
      );

      await logActivity(
        {
          userId: req.user!.id,
          organizationId: ticket.organization_id,
          eventType: archived ? "ticket_archived" : "ticket_unarchived",
          entityType: "support_ticket",
          entityId: id,
          message: `Ticket "${ticket.subject}" was ${archived ? "archived" : "restored from archive"}`,
          status: "info",
          suppressNotification: true,
        },
        req,
      );

      res.json({ ticket: result.rows[0] });
    } catch (err: any) {
      console.error("Admin ticket archive error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update archive state" });
    }
  },
);

router.delete(
  "/tickets/:id",
  authenticateToken,
  requireAdmin,
  [param("id").isUUID()],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res
          .status(400)
          .json({ error: "Invalid input", details: errors.array() });
      }

      const { id } = req.params;
      await query("DELETE FROM support_tickets WHERE id = $1", [id]);
      res.status(204).send();
    } catch (err: any) {
      console.error("Admin ticket delete error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to delete ticket" });
    }
  },
);

// ---------------------------------------------------------------------------
// Replies -- staff reply + optional internal/private note.
// ---------------------------------------------------------------------------
router.post(
  "/tickets/:id/replies",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("message").isLength({ min: 1 }).withMessage("Message is required"),
    body("is_internal").optional().isBoolean().withMessage("is_internal must be a boolean"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { message, is_internal } = req.body as { message: string; is_internal?: boolean };
      const isInternal = is_internal === true;
      const adminUserId = (req as any).user?.id as string;

      const ticketRes = await query(
        "SELECT organization_id, created_by, subject, first_responded_at FROM support_tickets WHERE id = $1",
        [id],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const ticket = ticketRes.rows[0];

      const replyResult = await query(
        `INSERT INTO support_ticket_replies (ticket_id, user_id, message, is_staff_reply, is_internal, created_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [id, adminUserId, message, true, isInternal, new Date().toISOString()],
      );

      if (replyResult.rows.length === 0) {
        throw new Error("Failed to create reply");
      }

      // A customer-visible staff reply counts as "first response" for SLA
      // purposes; an internal-only note does not.
      const shouldStampFirstResponse = !isInternal && !ticket.first_responded_at;

      await query(
        `UPDATE support_tickets
            SET updated_at = NOW(),
                first_responded_at = CASE WHEN $1 THEN COALESCE(first_responded_at, NOW()) ELSE first_responded_at END
          WHERE id = $2`,
        [shouldStampFirstResponse, id],
      );

      if (isInternal) {
        await logActivity(
          {
            userId: adminUserId,
            organizationId: ticket.organization_id,
            eventType: "ticket_internal_note",
            entityType: "support_ticket",
            entityId: id,
            message: `Added an internal note on ticket "${ticket.subject}"`,
            status: "info",
            suppressNotification: true,
            metadata: {
              ticket_id: id,
              reply_preview: message.substring(0, 100),
            },
          },
          req,
        );
      } else {
        let replyMessage = `Staff replied to your ticket: "${ticket.subject}"`;
        try {
          const guest = await ensureGuestAccessToken(id);
          replyMessage = appendGuestReturnLink(replyMessage, guest.url);
        } catch (guestErr) {
          console.warn("[Admin] Failed to issue guest ticket token for %s:", id, guestErr);
        }
        await logActivity(
          {
            userId: ticket.created_by,
            organizationId: ticket.organization_id,
            eventType: "ticket_reply",
            entityType: "support_ticket",
            entityId: id,
            message: replyMessage,
            status: "info",
            metadata: {
              ticket_id: id,
              reply_preview: message.substring(0, 100),
              is_staff_reply: true,
            },
          },
          req,
        );
      }

      const replyRow = replyResult.rows[0];

      // Internal notes still broadcast over the shared 'ticket_updates'
      // channel (so the admin's own open tab updates live), but the
      // customer-facing SSE handler in api/routes/support.ts drops any
      // payload with is_internal === true before it reaches the client.
      const notificationPayload = {
        type: "ticket_message",
        ticket_id: id,
        message_id: replyRow.id,
        message: replyRow.message,
        is_staff_reply: true,
        is_internal: isInternal,
        created_at: replyRow.created_at,
        sender_name: "Support Team",
      };
      try {
        await query('SELECT pg_notify($1, $2)', ['ticket_updates', JSON.stringify(notificationPayload)]);
      } catch (notifyErr) {
        console.warn('[Admin] Ticket NOTIFY failed for ticket %s:', id, notifyErr);
      }

      res.status(201).json({
        reply: {
          id: replyRow.id,
          ticket_id: replyRow.ticket_id,
          message: replyRow.message,
          created_at: replyRow.created_at,
          sender_type: "admin",
          sender_name: "Staff Member",
          is_internal: isInternal,
        },
      });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error:
            "support_ticket_replies table not found. Apply migrations before replying.",
        });
      }
      console.error("Admin ticket reply error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to add reply" });
    }
  },
);

router.patch(
  "/tickets/:id/replies/:replyId",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    param("replyId").isUUID().withMessage("Invalid reply id"),
    body("is_internal")
      .custom((value) => value === true || value === "true")
      .withMessage("Only marking a message private is supported"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          error: "Validation failed",
          errors: errors.array(),
          code: "VALIDATION_ERROR",
          timestamp: new Date().toISOString(),
        });
        return;
      }
      const { id, replyId } = req.params;
      const ticketCheck = await query(
        "SELECT id, organization_id, subject FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketCheck.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const reply = await markReplyPrivate(id, replyId);
      await logActivity(
        {
          userId: req.user!.id,
          organizationId: ticketCheck.rows[0].organization_id,
          eventType: "ticket_internal_note",
          entityType: "support_ticket",
          entityId: id,
          message: `Marked a message private on ticket "${ticketCheck.rows[0].subject}"`,
          status: "info",
          suppressNotification: true,
          metadata: { ticket_id: id, reply_id: replyId },
        },
        req,
      );
      res.json({
        reply: {
          id: reply.id,
          ticket_id: reply.ticket_id,
          message: reply.message,
          created_at: reply.created_at,
          sender_type: reply.is_staff_reply ? "admin" : "user",
          sender_name: reply.is_staff_reply ? "Staff Member" : "Customer",
          is_internal: true,
        },
      });
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Admin mark reply private error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to mark message private",
      });
    }
  },
);

router.get(
  "/tickets/:id/replies",
  authenticateToken,
  requireAdmin,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const ticketCheck = await query(
        "SELECT id FROM support_tickets WHERE id = $1",
        [id],
      );
      if (ticketCheck.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const repliesRes = await query(
        `SELECT r.id, r.ticket_id, r.message, r.is_staff_reply, r.is_internal, r.created_at,
                u.name as sender_name, u.email as sender_email
           FROM support_ticket_replies r
           JOIN users u ON u.id = r.user_id
          WHERE r.ticket_id = $1
          ORDER BY r.created_at ASC`,
        [id],
      );
      const replies = (repliesRes.rows || []).map((r: any) => ({
        id: r.id,
        ticket_id: r.ticket_id,
        message: r.message,
        created_at: r.created_at,
        sender_type: r.is_staff_reply ? "admin" : "user",
        sender_name: r.is_staff_reply
          ? "Staff Member"
          : r.sender_name || r.sender_email || "Unknown",
        is_internal: r.is_internal === true,
      }));
      res.json({ replies });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error:
            "support_ticket_replies table not found. Apply migrations before listing replies.",
        });
      }
      console.error("Admin list replies error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch replies" });
    }
  },
);

// ---------------------------------------------------------------------------
// Attachments -- admin-side only. Scoped under the ticket id; download and
// delete additionally take the attachment id.
// ---------------------------------------------------------------------------
router.get(
  "/tickets/:id/attachments",
  authenticateToken,
  requireAdmin,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id } = req.params;
      const result = await query(
        `SELECT a.id, a.ticket_id, a.reply_id, a.file_name, a.mime_type, a.size_bytes, a.created_at,
                a.md5,
                u.name AS uploaded_by_name, u.email AS uploaded_by_email
           FROM support_ticket_attachments a
           LEFT JOIN users u ON u.id = a.uploaded_by
          WHERE a.ticket_id = $1
          ORDER BY a.created_at DESC`,
        [id],
      );
      res.json({ attachments: result.rows || [] });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({ attachments: [] });
      }
      console.error("Admin ticket attachments list error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch attachments" });
    }
  },
);

router.post(
  "/tickets/:id/attachments",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("reply_id").optional({ checkFalsy: true }).isUUID().withMessage("Invalid reply id"),
  ],
  (req: Request, res: Response, next) => {
    // Wrap multer so LIMIT_FILE_SIZE maps to a clean 413 (parity with the client route).
    // Admins use the permissive upload (any allowed extension, no magic-byte gate).
    adminAttachmentUpload.single("file")(req, res, (err: any) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          res.status(413).json({ error: `File size exceeds limit of ${Math.round(config.MAX_FILE_SIZE / (1024 * 1024))}MB` });
          return;
        }
        res.status(400).json({ error: err.message || "File upload failed" });
        return;
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id } = req.params;
      const replyId = (req.body?.reply_id as string | undefined) || null;

      if (!req.file) {
        res.status(400).json({ error: "No file uploaded" });
        return;
      }

      const ticketRes = await query("SELECT id FROM support_tickets WHERE id = $1", [id]);
      if (ticketRes.rows.length === 0) {
        fs.unlinkSync(req.file.path);
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      // Quota parity with the client route: cap attachments per ticket.
      const MAX_ATTACHMENTS_PER_TICKET = config.TICKET_MAX_ATTACHMENTS_PER_TICKET;
      const countRes = await query(
        "SELECT COUNT(*)::int AS count FROM support_ticket_attachments WHERE ticket_id = $1",
        [id],
      );
      if ((countRes.rows[0]?.count ?? 0) >= MAX_ATTACHMENTS_PER_TICKET) {
        fs.unlinkSync(req.file.path);
        res.status(400).json({
          error: `This ticket already has the maximum of ${MAX_ATTACHMENTS_PER_TICKET} attachments.`,
        });
        return;
      }

      if (replyId) {
        // Scope the reply to BOTH the ticket AND the calling admin (parity with
        // the client route), so an admin can't associate an upload with another
        // user's reply.
        const replyRes = await query(
          "SELECT id FROM support_ticket_replies WHERE id = $1 AND ticket_id = $2 AND user_id = $3",
          [replyId, id, req.user!.id],
        );
        if (replyRes.rows.length === 0) {
          fs.unlinkSync(req.file.path);
          res.status(400).json({ error: "Reply not found on this ticket" });
          return;
        }
      }

      // Staff-trusted upload: admins may upload any allowed file type, so the
      // strict MIME / magic-byte / polyglot gates that protect customer uploads
      // are intentionally bypassed here. Only the size limit + per-ticket quota
      // still apply. md5 is hashed for integrity/dedup.
      const { createHash } = await import("crypto");
      let md5: string | null = null;
      try {
        const buf = fs.readFileSync(req.file.path);
        md5 = createHash("md5").update(buf).digest("hex");
      } catch {
        md5 = null;
      }

      const safeFileName = sanitizeFileNameForHeader(req.file.originalname) || "attachment";

      const result = await query(
        `INSERT INTO support_ticket_attachments
           (ticket_id, reply_id, uploaded_by, file_name, storage_key, mime_type, size_bytes, md5)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          id,
          replyId,
          req.user!.id,
          safeFileName,
          req.file.filename,
          req.file.mimetype,
          req.file.size,
          md5,
        ],
      );

      await logActivity(
        {
          userId: req.user!.id,
          organizationId: null,
          eventType: "ticket_attachment_uploaded",
          entityType: "support_ticket",
          entityId: id,
          message: `Attached file "${safeFileName}" to ticket`,
          status: "success",
          suppressNotification: true,
          metadata: { ticket_id: id, file_name: safeFileName, size_bytes: req.file.size },
        },
        req,
      );

      res.status(201).json({ attachment: result.rows[0] });
    } catch (err: any) {
      console.error("Admin ticket attachment upload error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to upload attachment" });
    }
  },
);

router.get(
  "/tickets/:id/attachments/:attachmentId",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    param("attachmentId").isUUID().withMessage("Invalid attachment id"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id, attachmentId } = req.params;
      const result = await query(
        "SELECT * FROM support_ticket_attachments WHERE id = $1 AND ticket_id = $2",
        [attachmentId, id],
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Attachment not found" });
        return;
      }
      const attachment = result.rows[0];
      const filePath = resolveTicketAttachmentPath(attachment.storage_key);
      if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: "Attachment file is missing on disk" });
        return;
      }
      // H1 parity with the client route: nosniff always; inline only for raster
      // images; every other type is forced to attachment so it can't render in-origin.
      const mimeType: string | null = attachment.mime_type || null;
      const disposition = resolveAttachmentDisposition(req.query.disposition, mimeType);
      const safeFileName = sanitizeFileNameForHeader(attachment.file_name);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Disposition",
        `${disposition}; filename="${encodeURIComponent(safeFileName)}"`,
      );
      if (mimeType) {
        res.setHeader("Content-Type", mimeType);
      }
      res.sendFile(filePath, (err) => {
        if (err && !res.headersSent) {
          console.error("Ticket attachment sendFile error:", err);
          res.status(500).json({ error: "Failed to download attachment" });
        }
      });
    } catch (err: any) {
      console.error("Admin ticket attachment download error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to download attachment" });
    }
  },
);

router.delete(
  "/tickets/:id/attachments/:attachmentId",
  authenticateToken,
  requireAdmin,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    param("attachmentId").isUUID().withMessage("Invalid attachment id"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const { id, attachmentId } = req.params;
      const result = await query(
        "DELETE FROM support_ticket_attachments WHERE id = $1 AND ticket_id = $2 RETURNING *",
        [attachmentId, id],
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Attachment not found" });
        return;
      }
      const attachment = result.rows[0];
      const filePath = resolveTicketAttachmentPath(attachment.storage_key);
      if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      await logActivity(
        {
          userId: req.user!.id,
          organizationId: null,
          eventType: "ticket_attachment_deleted",
          entityType: "support_ticket",
          entityId: id,
          message: `Removed attachment "${attachment.file_name}" from ticket`,
          status: "warning",
          suppressNotification: true,
        },
        req,
      );

      res.status(204).send();
    } catch (err: any) {
      console.error("Admin ticket attachment delete error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to delete attachment" });
    }
  },
);

router.get(
  "/tickets/:id/stream",
  authenticateSSE,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;

      // authenticateSSE (shared with support ticket stream + notification stream)
      // authenticates via the HttpOnly skypanel_auth_token cookie. EventSource
      // cannot send custom headers, and the browser auto-sends the cookie for
      // same-origin requests. We intentionally do NOT read a query param —
      // that would leak the token into proxy/CDN access logs.
      if (!req.user || req.user.role !== "admin") {
        res.status(403).json({ error: "Admin access required" });
        return;
      }

      // Keep cookie token for mid-stream revocation checks (logout / password reset).
      const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;
      if (!token) {
        res.status(401).json({ error: "Authentication token required" });
        return;
      }

      const ticketCheck = await query(
        "SELECT id FROM support_tickets WHERE id = $1",
        [id],
      );

      if (ticketCheck.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      res.write('data: {"type":"connected"}\n\n');

      let streamClosed = false;
      let heartbeat: NodeJS.Timeout | null = null;

      const closeStream = async (reason: string) => {
        if (streamClosed) {
          return;
        }
        streamClosed = true;
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        ticketNotificationService.removeListener("ticket_update", notificationHandler);
        try {
          res.write(`event: error\ndata: ${JSON.stringify({ error: reason })}\n\n`);
        } catch {
        }
        res.end();
      };

      const notificationHandler = async (
        payload: { ticket_id: string; [key: string]: unknown },
        rawPayload: string,
      ) => {
        if (payload.ticket_id !== id) {
          return;
        }
        const revoked = await tokenBlacklistService.isRevoked(token);
        if (revoked) {
          await closeStream("Token has been revoked");
          return;
        }
        try {
          res.write(`data: ${rawPayload}\n\n`);
        } catch {
        }
      };

      ticketNotificationService.on("ticket_update", notificationHandler);

      heartbeat = setInterval(async () => {
        const revoked = await tokenBlacklistService.isRevoked(token);
        if (revoked) {
          await closeStream("Token has been revoked");
          return;
        }
        try {
          res.write(": heartbeat\n\n");
        } catch {
          await closeStream("Client disconnected");
        }
      }, 30000);

      req.on("close", async () => {
        await closeStream("Client disconnected");
      });
    } catch (err: unknown) {
      console.error("Admin ticket stream error:", err);
      if (!res.headersSent) {
        sendSafeErrorResponse(res, err as Error, 500, {
          fallbackMessage: "Failed to establish stream",
        });
      }
    }
  },
);

/**
 * Map multer file-size errors from the attachment upload to a clear 413.
 *
 * multer enforces `limits.fileSize` as middleware, so a LIMIT_FILE_SIZE error
 * is emitted via next(err) and bypasses the route handler entirely — it must
 * be handled here (or it falls through to the global handler as a 500).
 */
router.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'Attachment must be 10MB or smaller' });
    return;
  }
  if (err?.message && /is not allowed/.test(err.message)) {
    res.status(400).json({ error: err.message });
    return;
  }
  next(err);
});

export default router;
