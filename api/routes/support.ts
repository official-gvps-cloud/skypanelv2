import express, { Request, Response } from "express";
import { body, param, validationResult } from "express-validator";
import fs from "fs";
import { authenticateToken, requireOrganization, type AuthenticatedRequest } from "../middleware/auth.js";
import { authenticateSSE } from "../middleware/sseAuth.js";
import { query } from "../lib/database.js";
import { logActivity } from "../services/activityLogger.js";
import { RoleService } from "../services/roles.js";
import { tokenBlacklistService } from "../services/tokenBlacklistService.js";
import { createCustomRateLimiter } from "../middleware/rateLimiting.js";
import { ticketNotificationService } from "../services/ticketNotificationService.js";
import { AUTH_COOKIE_NAME } from "../lib/authCookies.js";
import { sendSafeErrorResponse } from "../lib/errorHandling.js";
import {
  resolveTicketAttachmentPath,
  sanitizeFileNameForHeader,
  resolveAttachmentDisposition,
} from "../lib/ticketAttachmentConfig.js";
import {
  allowedTransitionsFrom,
  buildStatusTransitionSql,
  computeTicketDueBy,
  isAllowedTransition,
  isTerminalStatus,
  type SupportTicketStatus,
} from "../lib/ticketLifecycle.js";
import {
  buildTicketListQuery,
  parseTicketPagination,
} from "../lib/ticketFilters.js";
import {
  assertActiveDepartmentId,
  checkCsatEligibility,
  generateGuestTicketToken,
  getTicketByGuestToken,
  isCsatIneligible,
  isGuestTicketTokenFormat,
  listDepartments,
  parseCsatComment,
  parseCsatScore,
  sanitizeGuestReplies,
  sanitizeGuestTicket,
  stripGuestAccessSecret,
  submitTicketCsat,
} from "../services/supportDeskService.js";

const router = express.Router();
const supportMutationRateLimiter = createCustomRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 90,
  userType: "authenticated",
});
router.use((req: Request, res: Response, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
    supportMutationRateLimiter(req, res, next);
    return;
  }
  next();
});


const isMissingTableError = (err: any): boolean => {
  const msg = (err?.message || "").toLowerCase();
  return (
    msg.includes("could not find the table") ||
    (msg.includes("relation") && msg.includes("does not exist")) ||
    msg.includes("schema cache")
  );
};
const REOPEN_REQUEST_PREFIX = "[REOPEN_REQUEST]";

const notifyAdminsForTicketEvent = async ({
  organizationId,
  ticketId,
  subject,
  message,
  status,
  metadata = {},
  req,
}: {
  organizationId: string;
  ticketId: string;
  subject: string;
  message: string;
  status: "success" | "warning" | "error" | "info";
  metadata?: Record<string, unknown>;
  req: Request;
}) => {
  try {
    const adminUsersRes = await query("SELECT id FROM users WHERE role = $1", [
      "admin",
    ]);
    const adminUserIds = (adminUsersRes.rows || [])
      .map((row: any) => row.id as string)
      .filter((adminId: string) => adminId);

    await Promise.all(
      adminUserIds.map((adminId: string) =>
        logActivity(
          {
            userId: adminId,
            organizationId,
            eventType: "ticket_reply",
            entityType: "support_ticket",
            entityId: ticketId,
            message,
            status,
            metadata: {
              ticket_id: ticketId,
              ticket_subject: subject,
              ...metadata,
            },
          },
          req,
        ),
      ),
    );
  } catch (err) {
    console.warn("Failed to notify admins for ticket event:", err);
  }
};

const mapSupportTicketRow = (row: any) => {
  const { creator_id, creator_name, creator_email, ...ticketFields } = row;

  return stripGuestAccessSecret({
    ...ticketFields,
    creator: creator_id
      ? {
          id: creator_id,
          name: creator_name ?? null,
          email: creator_email ?? null,
          displayName: creator_name || creator_email || row.created_by,
        }
      : undefined,
  });
};

const DEPARTMENT_SELECT = `dept.name AS department_name, dept.slug AS department_slug`;
const DEPARTMENT_JOIN = `LEFT JOIN support_ticket_departments dept ON dept.id = st.department_id`;

const guestTicketMutationRateLimiter = createCustomRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  userType: "anonymous",
});

async function loadGuestReplies(ticketId: string) {
  const repliesRes = await query(
    `SELECT r.id, r.ticket_id, r.message, r.is_staff_reply, r.is_internal, r.created_at,
            u.name as sender_name, u.email as sender_email
       FROM support_ticket_replies r
       JOIN users u ON u.id = r.user_id
      WHERE r.ticket_id = $1 AND r.is_internal = FALSE
      ORDER BY r.created_at ASC`,
    [ticketId],
  );
  return sanitizeGuestReplies(repliesRes.rows || []);
}

// ---------------------------------------------------------------------------
// Guest ticket (email-link return) — public, token is the secret.
// Registered before authenticated /tickets routes. fraudGate allowlists
// /api/support/guest so a blocked IP can still follow an emailed link.
// ---------------------------------------------------------------------------
router.get("/guest/:token", async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token || "");
    if (!isGuestTicketTokenFormat(token)) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    const row = await getTicketByGuestToken(token);
    if (!row) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    const replies = await loadGuestReplies(String(row.id));
    res.json({
      ticket: sanitizeGuestTicket(row),
      replies,
    });
  } catch (err: any) {
    if (isMissingTableError(err)) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    console.error("Guest ticket fetch error:", err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch ticket" });
  }
});

router.post(
  "/guest/:token/replies",
  guestTicketMutationRateLimiter,
  [body("message").isLength({ min: 1 }).withMessage("Message is required")],
  async (req: Request, res: Response) => {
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
      const token = String(req.params.token || "");
      if (!isGuestTicketTokenFormat(token)) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const row = await getTicketByGuestToken(token);
      if (!row) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      if (isTerminalStatus(String(row.status))) {
        res.status(403).json({
          error:
            "This ticket is closed. Sign in to request a reopen, or wait for a staff reply.",
        });
        return;
      }
      const createdBy = row.created_by as string | null;
      if (!createdBy) {
        res.status(409).json({ error: "This ticket cannot accept guest replies." });
        return;
      }
      const message = String(req.body.message);
      const now = new Date().toISOString();
      const insertRes = await query(
        `INSERT INTO support_ticket_replies (ticket_id, user_id, message, is_staff_reply, created_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [row.id, createdBy, message, false, now],
      );
      await query("UPDATE support_tickets SET updated_at = $1 WHERE id = $2", [
        now,
        row.id,
      ]);
      await notifyAdminsForTicketEvent({
        organizationId: String(row.organization_id),
        ticketId: String(row.id),
        subject: String(row.subject),
        message: `New guest reply on ticket: "${row.subject}"`,
        status: "info",
        metadata: {
          is_user_reply: true,
          is_guest_reply: true,
          replied_by: createdBy,
          reply_preview: message.substring(0, 100),
        },
        req,
      });
      const replyRow = insertRes.rows[0];
      try {
        await query("SELECT pg_notify($1, $2)", [
          "ticket_updates",
          JSON.stringify({
            type: "ticket_message",
            ticket_id: replyRow.ticket_id,
            message_id: replyRow.id,
            message: replyRow.message,
            is_staff_reply: false,
            created_at: replyRow.created_at,
            sender_user_id: createdBy,
            sender_name: "Customer",
          }),
        ]);
      } catch (notifyErr) {
        console.warn("[Support] Guest ticket NOTIFY failed for ticket %s:", row.id, notifyErr);
      }
      res.status(201).json({
        reply: {
          id: replyRow.id,
          ticket_id: replyRow.ticket_id,
          message: replyRow.message,
          created_at: replyRow.created_at,
          sender_type: "user",
          sender_name: "You",
        },
      });
    } catch (err: any) {
      console.error("Guest ticket reply error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to add reply" });
    }
  },
);

router.post(
  "/guest/:token/satisfaction",
  guestTicketMutationRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || "");
      if (!isGuestTicketTokenFormat(token)) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const row = await getTicketByGuestToken(token);
      if (!row) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const eligibility = checkCsatEligibility({
        status: String(row.status),
        csat_submitted_at: row.csat_submitted_at as string | null,
      });
      if (isCsatIneligible(eligibility)) {
        res.status(eligibility.status).json({ error: eligibility.error });
        return;
      }
      const score = parseCsatScore(req.body?.score);
      if (score == null) {
        res.status(400).json({ error: "Score must be an integer from 1 to 5." });
        return;
      }
      const csat = await submitTicketCsat(
        String(row.id),
        score,
        parseCsatComment(req.body?.comment),
      );
      res.json({ csat });
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Guest ticket CSAT error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to record satisfaction",
      });
    }
  },
);

router.get(
  "/departments",
  authenticateToken,
  requireOrganization,
  async (_req: Request, res: Response) => {
    try {
      const departments = await listDepartments({ includeInactive: false });
      res.json({ departments });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({ departments: [] });
      }
      console.error("Support departments list error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to fetch departments",
      });
    }
  },
);

// List support tickets for user's organization with permission-based filtering
router.get("/tickets", authenticateToken, requireOrganization, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const userId = user.id;
    const organizationId = user.organizationId;
    const {
      page,
      limit,
      status,
      priority,
      category,
      search,
      sort,
    } = req.query as Record<string, string | undefined>;

    // Multi-tenancy scoping is built here, never delegated to the shared filter
    // helper: every ticket is scoped to the caller's organization, and members
    // WITHOUT tickets_view additionally see only tickets they created.
    // (Admins get all permissions via RoleService.checkPermission.)
    const hasTicketsViewPermission = await RoleService.checkPermission(
      userId,
      organizationId,
      'tickets_view'
    );

    const scopeClauses: string[] = ["st.organization_id = $1"];
    const scopeParams: any[] = [organizationId];
    if (!hasTicketsViewPermission) {
      scopeClauses.push("st.created_by = $2");
      scopeParams.push(userId);
    }

    // Same filter/sort vocabulary as the admin inbox (including the "active"
    // meta-status), minus the staff-only assigned_to/escalated/archived filters.
    const { where, params, orderBy, nextPlaceholder: idx } = buildTicketListQuery(
      { status, priority, category, search, sort },
      scopeClauses,
      scopeParams,
      { includeAdminFilters: false },
    );

    const {
      page: pageNum,
      limit: limitNum,
      offset,
    } = parseTicketPagination(page, limit, 25);

    const countResult = await query(
      `SELECT COUNT(*) AS total
         FROM support_tickets st
         LEFT JOIN users u ON u.id = st.created_by
         LEFT JOIN organizations org ON org.id = st.organization_id
        WHERE ${where}`,
      params,
    );
    const total = parseInt(countResult.rows[0]?.total || "0", 10);

    const result = await query(
      `SELECT
         st.*,
         u.id AS creator_id,
         u.name AS creator_name,
         u.email AS creator_email,
         org.name AS organization_name,
         org.slug AS organization_slug,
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
      tickets: (result.rows || []).map(mapSupportTicketRow),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
    });
  } catch (err: any) {
    console.error("Support tickets list error:", err);
    sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch tickets" });
  }
});

// Fetch a single ticket. The full-page detail route used to locate its ticket
// inside the list response, which stopped working once the list became filtered
// and paginated -- a ticket on page 2, or excluded by the active-status filter,
// would render as "not found". Scoping mirrors the attachments/stream endpoints
// below: organization always, plus creator when the member lacks tickets_view.
router.get(
  "/tickets/:id",
  authenticateToken,
  requireOrganization,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const user = (req as any).user;
      const { id } = req.params;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      const scopeParams: string[] = [id, organizationId];
      let creatorClause = "";
      if (userRole !== "admin") {
        const hasTicketsView = await RoleService.checkPermission(
          userId,
          organizationId,
          "tickets_view",
        );
        if (!hasTicketsView) {
          creatorClause = " AND st.created_by = $3";
          scopeParams.push(userId);
        }
      }

      const result = await query(
        `SELECT
           st.*,
           u.id AS creator_id,
           u.name AS creator_name,
           u.email AS creator_email,
           org.name AS organization_name,
           org.slug AS organization_slug,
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
         LEFT JOIN vps_instances vi ON st.vps_id = vi.id
         LEFT JOIN hosting_subscriptions hs ON st.hosting_subscription_id = hs.id
         LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
         LEFT JOIN platform_servers ps ON st.platform_server_id = ps.id
         LEFT JOIN platform_plans pp ON pp.id = ps.plan_id
         ${DEPARTMENT_JOIN}
        WHERE st.id = $1 AND st.organization_id = $2${creatorClause}`,
        scopeParams,
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      res.json({ ticket: mapSupportTicketRow(result.rows[0]) });
    } catch (err: any) {
      console.error("Support ticket fetch error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch ticket" });
    }
  },
);

router.post(
  "/tickets/:id/satisfaction",
  authenticateToken,
  requireOrganization,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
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
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const ticketRes = await query(
        `SELECT id, status, csat_submitted_at, created_by
           FROM support_tickets
          WHERE id = $1 AND organization_id = $2`,
        [req.params.id, organizationId],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const ticket = ticketRes.rows[0];
      if (ticket.created_by !== userId && user.role !== "admin") {
        const hasManage = await RoleService.checkPermission(
          userId,
          organizationId,
          "tickets_manage",
        );
        if (!hasManage) {
          res.status(403).json({ error: "Insufficient permissions" });
          return;
        }
      }
      const eligibility = checkCsatEligibility(ticket);
      if (isCsatIneligible(eligibility)) {
        res.status(eligibility.status).json({ error: eligibility.error });
        return;
      }
      const score = parseCsatScore(req.body?.score);
      if (score == null) {
        res.status(400).json({ error: "Score must be an integer from 1 to 5." });
        return;
      }
      const csat = await submitTicketCsat(
        ticket.id,
        score,
        parseCsatComment(req.body?.comment),
      );
      res.json({ csat });
    } catch (err: any) {
      if (err?.status) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("Ticket CSAT error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to record satisfaction",
      });
    }
  },
);

// Create a new support ticket
router.post(
  "/tickets",
  authenticateToken,
  requireOrganization,
  [
    body("subject").isLength({ min: 3 }).withMessage("Subject is required"),
    body("message").isLength({ min: 10 }).withMessage("Message is required"),
    body("priority")
      .isIn(["low", "medium", "high", "urgent"])
      .withMessage("Invalid priority"),
    body("category").isLength({ min: 2 }).withMessage("Category is required"),
    body("vpsId")
      .optional({ values: "falsy" })
      .isUUID()
      .withMessage("Invalid VPS ID"),
    body("hostingSubscriptionId")
      .optional({ values: "falsy" })
      .isUUID()
      .withMessage("Invalid hosting subscription ID"),
    body("platformServerId")
      .optional({ values: "falsy" })
      .isUUID()
      .withMessage("Invalid App Platform server ID"),
    body("departmentId")
      .optional({ values: "falsy" })
      .isUUID()
      .withMessage("Invalid department ID"),
    body("organizationId")
      .optional({ values: "falsy" })
      .isUUID()
      .withMessage("Invalid Organization ID"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const user = (req as any).user;
      const userId = user.id;
      
      // Determine target organization ID
      const targetOrganizationId = req.body.organizationId || user.organizationId;

      // Check tickets_create permission
      // RoleService.checkPermission handles:
      // 1. Global admin bypass (returns true)
      // 2. Organization membership check (returns false if not member)
      // 3. Permission check within organization
      const hasTicketsCreatePermission = await RoleService.checkPermission(
        userId,
        targetOrganizationId,
        'tickets_create'
      );

      if (!hasTicketsCreatePermission) {
        return res.status(403).json({
          error: 'Insufficient permissions',
          required: 'tickets_create',
        });
      }

      const organizationId = targetOrganizationId;

      const {
        subject,
        message,
        priority,
        category,
        vpsId,
        hostingSubscriptionId,
        platformServerId,
        departmentId,
      } = req.body;

    const linkedServiceCount = [vpsId, hostingSubscriptionId, platformServerId].filter(
      Boolean,
    ).length;
    if (linkedServiceCount > 1) {
      res.status(400).json({
        error:
          "A ticket can link only one service (VPS, hosting, or App Platform).",
      });
      return;
    }

    // If a VPS is linked, fetch its details first to store a snapshot
    let vpsLabelSnapshot = null;
    let vpsIpSnapshot = null;

    if (vpsId) {
      const vpsRes = await query(
        "SELECT label, ip_address FROM vps_instances WHERE id = $1 AND organization_id = $2",
        [vpsId, organizationId],
      );
      if (vpsRes.rows.length === 0) {
        res.status(400).json({
          error: "VPS instance not found or does not belong to this organization.",
        });
        return;
      }
      vpsLabelSnapshot = vpsRes.rows[0].label;
      vpsIpSnapshot = vpsRes.rows[0].ip_address;
    }

    // Hosting context, mirroring the VPS snapshot above. The lookup is scoped
    // by organization_id so a caller cannot attach another org's subscription,
    // and the domain/plan name are snapshotted so the ticket still reads
    // correctly after the subscription is renamed or cancelled.
    let resolvedHostingSubscriptionId: string | null = null;
    let hostingDomainSnapshot: string | null = null;
    let hostingPlanNameSnapshot: string | null = null;

    if (hostingSubscriptionId) {
      const hostingRes = await query(
        `SELECT hs.domain, hp.name AS plan_name
           FROM hosting_subscriptions hs
           LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
          WHERE hs.id = $1 AND hs.organization_id = $2`,
        [hostingSubscriptionId, organizationId],
      );
      if (hostingRes.rows.length === 0) {
        res.status(400).json({
          error:
            "Hosting subscription not found or does not belong to this organization.",
        });
        return;
      }
      resolvedHostingSubscriptionId = hostingSubscriptionId;
      hostingDomainSnapshot = hostingRes.rows[0].domain ?? null;
      hostingPlanNameSnapshot = hostingRes.rows[0].plan_name ?? null;
    }

    let resolvedPlatformServerId: string | null = null;
    let platformServerLabelSnapshot: string | null = null;
    let platformServerIpv4Snapshot: string | null = null;
    let platformPlanNameSnapshot: string | null = null;

    if (platformServerId) {
      const platformRes = await query(
        `SELECT ps.label, ps.ipv4, pp.name AS plan_name
           FROM platform_servers ps
           LEFT JOIN platform_plans pp ON pp.id = ps.plan_id
          WHERE ps.id = $1
            AND ps.organization_id = $2
            AND ps.status <> 'destroyed'`,
        [platformServerId, organizationId],
      );
      if (platformRes.rows.length === 0) {
        res.status(400).json({
          error:
            "App Platform server not found or does not belong to this organization.",
        });
        return;
      }
      resolvedPlatformServerId = platformServerId;
      platformServerLabelSnapshot = platformRes.rows[0].label ?? null;
      platformServerIpv4Snapshot = platformRes.rows[0].ipv4 ?? null;
      platformPlanNameSnapshot = platformRes.rows[0].plan_name ?? null;
    }

    const dueBy = computeTicketDueBy(priority);
    let resolvedDepartmentId: string | null = null;
    try {
      resolvedDepartmentId = await assertActiveDepartmentId(departmentId);
    } catch (deptErr: any) {
      if (deptErr?.status) {
        res.status(deptErr.status).json({ error: deptErr.message });
        return;
      }
      throw deptErr;
    }
    const guestToken = generateGuestTicketToken();

    const result = await query(
      `INSERT INTO support_tickets (organization_id, created_by, subject, message, priority, category, status, vps_id, vps_label_snapshot, vps_ip_snapshot, hosting_subscription_id, hosting_domain_snapshot, hosting_plan_name_snapshot, platform_server_id, platform_server_label_snapshot, platform_server_ipv4_snapshot, platform_plan_name_snapshot, due_by, department_id, guest_access_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING *`,
      [
        organizationId,
        userId,
        subject,
        message,
        priority,
        category,
        "open",
        vpsId || null,
        vpsLabelSnapshot,
        vpsIpSnapshot,
        resolvedHostingSubscriptionId,
        hostingDomainSnapshot,
        hostingPlanNameSnapshot,
        resolvedPlatformServerId,
        platformServerLabelSnapshot,
        platformServerIpv4Snapshot,
        platformPlanNameSnapshot,
        dueBy,
        resolvedDepartmentId,
        guestToken,
      ],
    );

    const ticket = mapSupportTicketRow(result.rows[0]);

    // Use the snapshot label for notification if available
    const vpsLabel = vpsLabelSnapshot;

      await notifyAdminsForTicketEvent({
        organizationId,
        ticketId: ticket.id,
        subject: ticket.subject,
        message: `New support ticket opened: "${ticket.subject}"`,
        status: "info",
        metadata: {
          is_new_ticket: true,
          created_by: userId,
          priority,
          category,
          message_preview: String(message || "").substring(0, 100),
          vps_id: vpsId,
          vps_label: vpsLabel,
          hosting_subscription_id: resolvedHostingSubscriptionId,
          hosting_domain_snapshot: hostingDomainSnapshot,
          hosting_plan_name_snapshot: hostingPlanNameSnapshot,
          platform_server_id: resolvedPlatformServerId,
          platform_server_label_snapshot: platformServerLabelSnapshot,
          department_id: resolvedDepartmentId,
        },
        req,
      });

      res.status(201).json({ ticket });
    } catch (err: any) {
      console.error("Create ticket error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to create ticket" });
    }
  },
);

// List replies for a ticket (organization scoped)
router.get(
  "/tickets/:id/replies",
  authenticateToken,
  requireOrganization,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const organizationId = (req as any).user.organizationId;

      const ticketCheck = await query(
        "SELECT id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );
      if (ticketCheck.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      // is_internal replies are staff-only notes -- never surface them here.
      const repliesRes = await query(
        `SELECT r.id, r.ticket_id, r.message, r.is_staff_reply, r.created_at,
                r.user_id as sender_user_id,
                u.name as sender_name, u.email as sender_email
           FROM support_ticket_replies r
           JOIN users u ON u.id = r.user_id
          WHERE r.ticket_id = $1 AND r.is_internal = FALSE
          ORDER BY r.created_at ASC`,
        [id],
      );

      const replies = (repliesRes.rows || []).map((r: any) => ({
        id: r.id,
        ticket_id: r.ticket_id,
        message: r.message,
        created_at: r.created_at,
        sender_type: r.is_staff_reply ? "admin" : "user",
        sender_user_id: r.is_staff_reply ? undefined : r.sender_user_id,
        sender_name: r.is_staff_reply
          ? "Staff Member"
          : r.sender_name || r.sender_email || "Unknown",
      }));

      res.json({ replies });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error:
            "support_ticket_replies table not found. Apply migrations before listing replies.",
        });
      }
      console.error("List ticket replies error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch replies" });
    }
  },
);

// Reply to a ticket (organization scoped, user reply)
router.post(
  "/tickets/:id/replies",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("message").isLength({ min: 1 }).withMessage("Message is required"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { message } = req.body as { message: string };
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Check tickets_manage permission for non-admin users
      if (userRole !== 'admin') {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        if (!hasTicketsManagePermission) {
          // Allow ticket creator to reply
          const ticketCreatorRes = await query(
            "SELECT created_by FROM support_tickets WHERE id = $1",
            [id],
          );
          if (ticketCreatorRes.rows.length === 0 || ticketCreatorRes.rows[0].created_by !== userId) {
            return res.status(403).json({
              error: 'Insufficient permissions to reply to this ticket',
              required: 'tickets_manage',
            });
          }
        }
      }

      const ticketCheckRes = await query(
        "SELECT id, status, priority, subject, organization_id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );
      if (ticketCheckRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }
      const ticket = ticketCheckRes.rows[0];
      // Resolved and closed are both terminal for customers: free replies are
      // blocked; use the reopen-request endpoint to continue the conversation.
      if (isTerminalStatus(ticket.status)) {
        res.status(403).json({
          error:
            "This ticket is closed. Submit a reopen request to continue this conversation.",
        });
        return;
      }

      const now = new Date().toISOString();
      const insertRes = await query(
        `INSERT INTO support_ticket_replies (ticket_id, user_id, message, is_staff_reply, created_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [id, userId, message, false, now],
      );
      if (insertRes.rows.length === 0) {
        throw new Error("Failed to create reply");
      }
      await query(
        "UPDATE support_tickets SET updated_at = $1 WHERE id = $2",
        [now, id],
      );

      await notifyAdminsForTicketEvent({
        organizationId: ticket.organization_id,
        ticketId: id,
        subject: ticket.subject,
        message: `New customer reply on ticket: "${ticket.subject}"`,
        status: "info",
        metadata: {
          is_user_reply: true,
          replied_by: userId,
          reply_preview: String(message || "").substring(0, 100),
        },
        req,
      });

      const replyRow = insertRes.rows[0];
      const userRes = await query(
        "SELECT name, email FROM users WHERE id = $1",
        [userId],
      );
      const senderName =
        userRes.rows[0]?.name || userRes.rows[0]?.email || "Unknown";

      // Notify SSE listeners
      const notificationPayload = {
        type: "ticket_message",
        ticket_id: replyRow.ticket_id,
        message_id: replyRow.id,
        message: replyRow.message,
        is_staff_reply: false,
        created_at: replyRow.created_at,
        sender_user_id: userId,
        sender_name: senderName,
      };
      try {
        await query('SELECT pg_notify($1, $2)', ['ticket_updates', JSON.stringify(notificationPayload)]);
      } catch (notifyErr) {
        console.warn('[Support] Ticket NOTIFY failed for ticket %s:', id, notifyErr);
      }

      res.status(201).json({
        reply: {
          id: replyRow.id,
          ticket_id: replyRow.ticket_id,
          message: replyRow.message,
          created_at: replyRow.created_at,
          sender_type: "user",
          sender_user_id: userId,
          sender_name: senderName,
        },
      });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error:
            "support_ticket_replies table not found. Apply migrations before replying.",
        });
      }
      console.error("Create ticket reply error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to add reply" });
    }
  },
);

// Update ticket status
router.put(
  "/tickets/:id/status",
  authenticateToken,
  requireOrganization,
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
      const { status } = req.body;
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Fetch the ticket (with created_by) before the permission check so the
      // self-service branch can verify actual ownership, not just org membership.
      const ticketRes = await query(
        "SELECT id, subject, organization_id, created_by, status, priority FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const ticketRow = ticketRes.rows[0];
      const currentStatus = ticketRow.status as SupportTicketStatus;

      // Clients with tickets_manage may set any status; otherwise a client may
      // only resolve/close a ticket THEY created (never a colleague's ticket).
      if (userRole !== 'admin') {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        const canSelfResolveOwnTicket =
          ['resolved', 'closed'].includes(status) && ticketRow.created_by === userId;
        if (!hasTicketsManagePermission && !canSelfResolveOwnTicket) {
          return res.status(403).json({
            error: 'Insufficient permissions',
            required: 'tickets_manage',
          });
        }
      }

      // Enforce the same transition table as the admin route -- this endpoint
      // previously validated nothing, so a client could jump between any two
      // statuses that the admin surface forbids.
      if (!isAllowedTransition(currentStatus, status)) {
        res.status(400).json({
          error: `Invalid status transition from ${currentStatus} to ${status}. Allowed transitions: ${allowedTransitionsFrom(currentStatus).join(", ")}`,
        });
        return;
      }

      // Shared completion bookkeeping. This route previously wrote status alone,
      // which is why resolved/closed tickets carried a NULL resolved_at and an
      // SLA clock that never stopped.
      const transition = buildStatusTransitionSql({
        nextStatus: status,
        currentStatus,
        priority: ticketRow.priority,
      });
      const result = await query(
        `UPDATE support_tickets SET ${transition.setSql}
          WHERE id = $${transition.nextPlaceholder}
         RETURNING *`,
        [...transition.params, id],
      );

      const ticket = ticketRes.rows[0];

      if (status !== currentStatus) {
        // Parity with the admin route: broadcast so an open staff tab reflects
        // a customer-initiated resolve/close without a manual refresh.
        try {
          await query('SELECT pg_notify($1, $2)', [
            'ticket_updates',
            JSON.stringify({
              type: "ticket_status_change",
              ticket_id: id,
              new_status: status,
            }),
          ]);
        } catch (notifyErr) {
          console.warn('[Support] Ticket NOTIFY failed for ticket %s:', id, notifyErr);
        }
      }

      await notifyAdminsForTicketEvent({
        organizationId,
        ticketId: id,
        subject: ticket.subject,
        message: `Ticket status updated to "${status}"`,
        status: "info",
        metadata: {
          status_change: status,
          updated_by: userId,
        },
        req,
      });

      res.json({ ticket: result.rows[0] });
    } catch (err: any) {
      console.error("Update ticket status error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update ticket status" });
    }
  },
);

// Update ticket priority
router.put(
  "/tickets/:id/priority",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("priority")
      .isIn(["low", "medium", "high", "urgent"])
      .withMessage("Invalid priority"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { priority } = req.body;
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Check tickets_manage permission for non-admin users
      if (userRole !== 'admin') {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        if (!hasTicketsManagePermission) {
          return res.status(403).json({
            error: 'Insufficient permissions',
            required: 'tickets_manage',
          });
        }
      }

      const ticketRes = await query(
        "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const result = await query(
        "UPDATE support_tickets SET priority = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
        [priority, id],
      );

      const ticket = ticketRes.rows[0];

      await notifyAdminsForTicketEvent({
        organizationId,
        ticketId: id,
        subject: ticket.subject,
        message: `Ticket priority updated to "${priority}"`,
        status: "info",
        metadata: {
          priority_change: priority,
          updated_by: userId,
        },
        req,
      });

      res.json({ ticket: result.rows[0] });
    } catch (err: any) {
      console.error("Update ticket priority error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update ticket priority" });
    }
  },
);

// Assign ticket to a user
router.put(
  "/tickets/:id/assign",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("assigned_to").isUUID().withMessage("Invalid user ID"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { assigned_to } = req.body;
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;
      const isGlobalAdmin = userRole === 'admin';

      // Check tickets_manage permission for non-admin users
      if (!isGlobalAdmin) {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        if (!hasTicketsManagePermission) {
          return res.status(403).json({
            error: 'Insufficient permissions',
            required: 'tickets_manage',
          });
        }
      }

      // A platform admin operates across every organization's tickets (the
      // admin dashboard's cross-org support queue), so scope the ticket
      // lookup by the ticket's own organization rather than requiring the
      // admin to also be a member of it. Non-admin org staff keep the
      // existing same-org-only behavior.
      const ticketRes = await query(
        isGlobalAdmin
          ? "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1"
          : "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        isGlobalAdmin ? [id] : [id, organizationId],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const ticket = ticketRes.rows[0];
      const assignmentOrgId = ticket.organization_id;

      // Verify the assigned user exists and belongs to the ticket's organization
      const userRes = await query(
        `SELECT u.id, u.name FROM users u
         JOIN organization_members om ON om.user_id = u.id
         WHERE u.id = $1 AND om.organization_id = $2`,
        [assigned_to, assignmentOrgId],
      );

      if (userRes.rows.length === 0) {
        res.status(404).json({ error: "User not found in organization" });
        return;
      }

      const result = await query(
        "UPDATE support_tickets SET assigned_to = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
        [assigned_to, id],
      );

      const assignedUser = userRes.rows[0];

      await notifyAdminsForTicketEvent({
        organizationId: assignmentOrgId,
        ticketId: id,
        subject: ticket.subject,
        message: `Ticket assigned to ${assignedUser.name}`,
        status: "info",
        metadata: {
          assigned_to: assigned_to,
          assigned_to_name: assignedUser.name,
          updated_by: userId,
        },
        req,
      });

      res.json({ ticket: result.rows[0] });
    } catch (err: any) {
      console.error("Assign ticket error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to assign ticket" });
    }
  },
);

// Delete a ticket
router.delete(
  "/tickets/:id",
  authenticateToken,
  requireOrganization,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Check tickets_manage permission for non-admin users
      if (userRole !== 'admin') {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        if (!hasTicketsManagePermission) {
          return res.status(403).json({
            error: 'Insufficient permissions',
            required: 'tickets_manage',
          });
        }
      }

      const ticketRes = await query(
        "SELECT id, subject FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }


      // Delete the ticket (cascade will delete replies)
      await query("DELETE FROM support_tickets WHERE id = $1", [id]);

      res.json({ message: "Ticket deleted successfully", ticket_id: id });
    } catch (err: any) {
      console.error("Delete ticket error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to delete ticket" });
    }
  },
);

// Update a ticket reply
router.put(
  "/tickets/:id/replies/:replyId",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    param("replyId").isUUID().withMessage("Invalid reply id"),
    body("message").isLength({ min: 1 }).withMessage("Message is required"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id, replyId } = req.params;
      const { message } = req.body;
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Check tickets_manage permission for non-admin users
      if (userRole !== 'admin') {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        if (!hasTicketsManagePermission) {
          // Allow reply creator to update their own reply
          const replyRes = await query(
            "SELECT user_id FROM support_ticket_replies WHERE id = $1 AND ticket_id = $2",
            [replyId, id],
          );

          if (replyRes.rows.length === 0 || replyRes.rows[0].user_id !== userId) {
            return res.status(403).json({
              error: 'Insufficient permissions to update this reply',
              required: 'tickets_manage',
            });
          }
        }
      }

      // Verify ticket belongs to organization
      const ticketRes = await query(
        "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const ticket = ticketRes.rows[0];

      // Update the reply
      const result = await query(
        "UPDATE support_ticket_replies SET message = $1 WHERE id = $2 AND ticket_id = $3 RETURNING *",
        [message, replyId, id],
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: "Reply not found" });
        return;
      }

      await notifyAdminsForTicketEvent({
        organizationId,
        ticketId: id,
        subject: ticket.subject,
        message: `Reply updated on ticket: "${ticket.subject}"`,
        status: "info",
        metadata: {
          reply_id: replyId,
          updated_by: userId,
        },
        req,
      });

      res.json({ reply: result.rows[0] });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error: "support_ticket_replies table not found. Apply migrations before updating replies.",
        });
      }
      console.error("Update reply error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to update reply" });
    }
  },
);

// Delete a ticket reply
router.delete(
  "/tickets/:id/replies/:replyId",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    param("replyId").isUUID().withMessage("Invalid reply id"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id, replyId } = req.params;
      const user = (req as any).user;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Check tickets_manage permission for non-admin users
      if (userRole !== 'admin') {
        const hasTicketsManagePermission = await RoleService.checkPermission(
          userId,
          organizationId,
          'tickets_manage'
        );

        if (!hasTicketsManagePermission) {
          // Allow reply creator to delete their own reply
          const replyRes = await query(
            "SELECT user_id FROM support_ticket_replies WHERE id = $1 AND ticket_id = $2",
            [replyId, id],
          );

          if (replyRes.rows.length === 0 || replyRes.rows[0].user_id !== userId) {
            return res.status(403).json({
              error: 'Insufficient permissions to delete this reply',
              required: 'tickets_manage',
            });
          }
        }
      }

      // Verify ticket belongs to organization
      const ticketRes = await query(
        "SELECT id, subject, organization_id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );

      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const ticket = ticketRes.rows[0];

      // Delete the reply
      const result = await query(
        "DELETE FROM support_ticket_replies WHERE id = $1 AND ticket_id = $2 RETURNING *",
        [replyId, id],
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: "Reply not found" });
        return;
      }

      await notifyAdminsForTicketEvent({
        organizationId,
        ticketId: id,
        subject: ticket.subject,
        message: `Reply deleted from ticket: "${ticket.subject}"`,
        status: "warning",
        metadata: {
          reply_id: replyId,
          deleted_by: userId,
        },
        req,
      });

      res.json({ message: "Reply deleted successfully", reply_id: replyId });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error: "support_ticket_replies table not found. Apply migrations before deleting replies.",
        });
      }
      console.error("Delete reply error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to delete reply" });
    }
  },
);

// Request ticket reopen (organization scoped, user request)
router.post(
  "/tickets/:id/reopen-request",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    body("message")
      .optional()
      .isString()
      .isLength({ max: 2000 })
      .withMessage("Message must be at most 2000 characters"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { id } = req.params;
      const { message } = req.body as { message?: string };
      const organizationId = (req as any).user.organizationId;
      const userId = (req as any).user.id;

      const ticketRes = await query(
        "SELECT id, status, priority, subject, organization_id FROM support_tickets WHERE id = $1 AND organization_id = $2",
        [id, organizationId],
      );
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const ticket = ticketRes.rows[0];
      // Resolved and closed both lock customer free-replies; either may use
      // reopen-request to return the ticket to the active queue.
      if (!isTerminalStatus(ticket.status)) {
        res.status(400).json({
          error: "Only resolved or closed tickets can be reopened.",
        });
        return;
      }

      const recentRequestRes = await query(
        `SELECT created_at
           FROM support_ticket_replies
          WHERE ticket_id = $1
            AND user_id = $2
            AND is_staff_reply = FALSE
            AND message LIKE $3
          ORDER BY created_at DESC
          LIMIT 1`,
        [id, userId, `${REOPEN_REQUEST_PREFIX}%`],
      );

      if (recentRequestRes.rows.length > 0) {
        const lastRequestedAt = new Date(
          recentRequestRes.rows[0].created_at,
        ).getTime();
        const fiveMinutes = 5 * 60 * 1000;
        if (Date.now() - lastRequestedAt < fiveMinutes) {
          res.status(429).json({
            error:
              "A reopen request was already sent recently. Please wait a few minutes before trying again.",
          });
          return;
        }
      }

      const requestedMessage =
        typeof message === "string" ? message.trim() : "";
      const statusWord =
        ticket.status === "resolved" ? "resolved" : "closed";
      const reopenMessage =
        requestedMessage.length > 0
          ? `${REOPEN_REQUEST_PREFIX} Customer requested this ${statusWord} ticket to be reopened.\n\nCustomer note:\n${requestedMessage}`
          : `${REOPEN_REQUEST_PREFIX} Customer requested this ${statusWord} ticket to be reopened.`;
      const now = new Date().toISOString();

      const insertRes = await query(
        `INSERT INTO support_ticket_replies (ticket_id, user_id, message, is_staff_reply, created_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [id, userId, reopenMessage, false, now],
      );

      if (insertRes.rows.length === 0) {
        throw new Error("Failed to submit reopen request");
      }

      // Move the ticket back to `open` so it reappears in the active admin
      // queue (reopen bookkeeping clears stamps and issues a fresh SLA).
      const transition = buildStatusTransitionSql({
        nextStatus: "open",
        currentStatus: ticket.status as SupportTicketStatus,
        priority: ticket.priority,
      });
      await query(
        `UPDATE support_tickets SET ${transition.setSql} WHERE id = $${transition.nextPlaceholder}`,
        [...transition.params, id],
      );

      try {
        await query('SELECT pg_notify($1, $2)', [
          'ticket_updates',
          JSON.stringify({
            type: "ticket_status_change",
            ticket_id: id,
            new_status: "open",
          }),
        ]);
      } catch (notifyErr) {
        console.warn('[Support] Ticket NOTIFY failed for ticket %s:', id, notifyErr);
      }

      await notifyAdminsForTicketEvent({
        organizationId: ticket.organization_id,
        ticketId: id,
        subject: ticket.subject,
        message: `Reopen requested for ticket: "${ticket.subject}"`,
        status: "warning",
        metadata: {
          is_reopen_request: true,
          requested_by: userId,
          note_preview: requestedMessage.substring(0, 100),
        },
        req,
      });

      const replyRow = insertRes.rows[0];
      const userRes = await query(
        "SELECT name, email FROM users WHERE id = $1",
        [userId],
      );
      const senderName =
        userRes.rows[0]?.name || userRes.rows[0]?.email || "Unknown";

      res.status(201).json({
        message: "Reopen request submitted",
        reply: {
          id: replyRow.id,
          ticket_id: replyRow.ticket_id,
          message: replyRow.message,
          created_at: replyRow.created_at,
          sender_type: "user",
          sender_user_id: userId,
          sender_name: senderName,
        },
      });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.status(400).json({
          error:
            "support_ticket_replies table not found. Apply migrations before requesting a reopen.",
        });
      }
      console.error("Ticket reopen request error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to request ticket reopen" });
    }
  },
);

// Stream real-time updates for a specific ticket (SSE)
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

      // authenticateSSE (shared with admin ticket stream + notification stream)
      // authenticates via the HttpOnly skypanel_auth_token cookie. EventSource
      // cannot send custom headers, and the browser auto-sends the cookie for
      // same-origin requests. We intentionally do NOT read a query param —
      // that would leak the token into proxy/CDN access logs.
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(403).json({ error: "Organization data not found" });
        return;
      }

      // Keep cookie token for mid-stream revocation checks (logout / password reset).
      const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;
      if (!token) {
        res.status(401).json({ error: "Authentication token required" });
        return;
      }

      // Verify ticket belongs to user's organization AND (for members without
      // tickets_view) was created by the caller — mirrors the REST attachment
      // endpoints so a member can't open an SSE stream to a colleague's ticket.
      const userId = req.user?.id;
      const userRole = req.user?.role;
      let streamScopeSql =
        "SELECT id FROM support_tickets WHERE id = $1 AND organization_id = $2";
      const streamScopeParams: string[] = [id, organizationId];
      if (userRole !== "admin" && userId) {
        const hasTicketsView = await RoleService.checkPermission(
          userId,
          organizationId,
          "tickets_view",
        );
        if (!hasTicketsView) {
          streamScopeSql += " AND created_by = $3";
          streamScopeParams.push(userId);
        }
      }

      const ticketCheck = await query(streamScopeSql, streamScopeParams);

      if (ticketCheck.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      // Set up SSE
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no"); // Disable nginx buffering

      // Send initial connection success
      res.write('data: {"type":"connected"}\n\n');

      // Subscribe to the shared ticket notification service (one DB connection
      // shared across all SSE clients) instead of allocating a dedicated pg
      // client per connection to prevent connection-pool exhaustion.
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
          // no-op
        }
        res.end();
      };

      // Handle notifications: filter by ticket_id first, then check revocation
      // only when we are actually about to write to the stream, to avoid a
      // Redis round-trip for every ticket event across the entire app.
      const notificationHandler = async (
        payload: { ticket_id: string; is_internal?: boolean; [key: string]: unknown },
        rawPayload: string,
      ) => {
        if (payload.ticket_id !== id) {
          return;
        }
        // Internal/private staff notes broadcast on the same channel so the
        // admin's own tab updates live -- never forward them to a customer.
        if (payload.is_internal === true) {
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
          // Client gone
        }
      };

      ticketNotificationService.on("ticket_update", notificationHandler);

      // Send heartbeat every 30 seconds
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

      // Cleanup on client disconnect
      req.on("close", async () => {
        await closeStream("Client disconnected");
      });
    } catch (err: unknown) {
      console.error("Ticket stream error:", err);
      if (!res.headersSent) {
        sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to establish stream" });
      }
    }
  },
);

// ---------------------------------------------------------------------------
// Client Ticket Attachments Endpoints
// ---------------------------------------------------------------------------
router.get(
  "/tickets/:id/attachments",
  authenticateToken,
  requireOrganization,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }
      const user = (req as any).user;
      const { id } = req.params;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // Scope the ticket by org AND (unless the user has tickets_view or is an
      // admin) by creator — mirrors the GET /tickets list gate so a member
      // without ticket visibility cannot enumerate other users' attachments.
      let ticketScopeSql =
        "SELECT id FROM support_tickets WHERE id = $1 AND organization_id = $2";
      const ticketScopeParams: (string)[] = [id, organizationId];
      if (userRole !== "admin") {
        const hasTicketsView = await RoleService.checkPermission(
          userId,
          organizationId,
          "tickets_view"
        );
        if (!hasTicketsView) {
          ticketScopeSql += " AND created_by = $3";
          ticketScopeParams.push(userId);
        }
      }

      const ticketRes = await query(ticketScopeSql, ticketScopeParams);
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const result = await query(
        `SELECT a.id, a.ticket_id, a.reply_id, a.file_name, a.mime_type, a.size_bytes, a.created_at,
                a.md5,
                u.name AS uploaded_by_name, u.email AS uploaded_by_email
           FROM support_ticket_attachments a
           LEFT JOIN users u ON u.id = a.uploaded_by
          WHERE a.ticket_id = $1
          ORDER BY a.created_at DESC`,
        [id]
      );
      res.json({ attachments: result.rows || [] });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({ attachments: [] });
      }
      console.error("Support ticket attachments list error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch attachments" });
    }
  }
);

/** Customer uploads disabled — only support staff may attach files. */
router.post(
  "/tickets/:id/attachments",
  authenticateToken,
  requireOrganization,
  [param("id").isUUID().withMessage("Invalid ticket id")],
  async (_req: Request, res: Response) => {
    res.status(403).json({
      error: "File attachments can only be added by support staff. Paste logs or details as text instead.",
    });
  },
);

router.get(
  "/tickets/:id/attachments/:attachmentId",
  authenticateToken,
  requireOrganization,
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
      const user = (req as any).user;
      const { id, attachmentId } = req.params;
      const organizationId = user.organizationId;
      const userId = user.id;
      const userRole = user.role;

      // C2: scope the ticket by org AND (unless tickets_view/admin) by creator.
      let ticketScopeSql =
        "SELECT id FROM support_tickets WHERE id = $1 AND organization_id = $2";
      const ticketScopeParams: (string)[] = [id, organizationId];
      if (userRole !== "admin") {
        const hasTicketsView = await RoleService.checkPermission(
          userId,
          organizationId,
          "tickets_view"
        );
        if (!hasTicketsView) {
          ticketScopeSql += " AND created_by = $3";
          ticketScopeParams.push(userId);
        }
      }

      const ticketRes = await query(ticketScopeSql, ticketScopeParams);
      if (ticketRes.rows.length === 0) {
        res.status(404).json({ error: "Ticket not found" });
        return;
      }

      const result = await query(
        "SELECT * FROM support_ticket_attachments WHERE id = $1 AND ticket_id = $2",
        [attachmentId, id]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: "Attachment not found" });
        return;
      }

      const attachment = result.rows[0];
      const filePath = resolveTicketAttachmentPath(attachment.storage_key);
      if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: "Attachment file missing from storage" });
        return;
      }

      // H1: harden serving — nosniff always; inline only for raster images;
      // every other type is forced to attachment so it can't render in-origin.
      const safeFileName = sanitizeFileNameForHeader(attachment.file_name);
      const mimeType: string | null = attachment.mime_type || null;
      const disposition = resolveAttachmentDisposition(req.query.disposition, mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Disposition",
        `${disposition}; filename="${encodeURIComponent(safeFileName)}"`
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
      console.error("Support ticket attachment download error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to download attachment" });
    }
  }
);

router.delete(
  "/tickets/:id/attachments/:attachmentId",
  authenticateToken,
  requireOrganization,
  [
    param("id").isUUID().withMessage("Invalid ticket id"),
    param("attachmentId").isUUID().withMessage("Invalid attachment id"),
  ],
  async (_req: Request, res: Response) => {
    res.status(403).json({
      error: "Customers cannot remove ticket attachments. Contact support if you need a file removed.",
    });
  },
);

export default router;
