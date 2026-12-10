/**
 * Admin session/device management + active-impersonation visibility.
 *
 * Mounted in api/routes/admin/index.ts (`router.use("/sessions", sessionsRouter)`)
 * so every route below is served under /api/admin/sessions/*.
 *
 * Reuses api/services/sessionService.ts (list/revoke) rather than
 * duplicating its logic — this file only adds the admin-facing (any user,
 * not just "self") routes around it.
 */
import express, { type Request, type Response } from "express";
import { param, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { query } from "../../lib/database.js";
import { logActivity } from "../../services/activityLogger.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  listSessions,
  revokeSession,
  revokeAllOtherSessions,
  SessionNotFoundError,
  CannotRevokeCurrentSessionError,
} from "../../services/sessionService.js";
import { tokenBlacklistService } from "../../services/tokenBlacklistService.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

/**
 * List currently-active impersonation sessions, reconstructed from the
 * activity log (no dedicated table — see the plan's "keep it simple" note).
 * An admin's `impersonation_start` row counts as still-active when: it's
 * within the 1h impersonation token lifetime, and no later
 * `impersonation_end` row exists for the same (admin, target) pair.
 *
 * GET /api/admin/sessions/impersonations/active
 */
router.get(
  "/impersonations/active",
  async (_req: Request, res: Response) => {
    try {
      const result = await query(
        `SELECT
           s.id AS activity_id,
           s.user_id AS admin_id,
           s.entity_id AS target_user_id,
           s.created_at AS started_at,
           s.metadata->'changes'->>'impersonationJti' AS jti,
           admin_u.name AS admin_name,
           admin_u.email AS admin_email,
           target_u.name AS target_name,
           target_u.email AS target_email
         FROM activity_logs s
         LEFT JOIN users admin_u ON admin_u.id = s.user_id
         LEFT JOIN users target_u ON target_u.id::text = s.entity_id
         WHERE s.event_type = 'impersonation_start'
           AND s.created_at > NOW() - INTERVAL '1 hour'
           AND NOT EXISTS (
             SELECT 1 FROM activity_logs e
             WHERE e.event_type = 'impersonation_end'
               AND e.user_id = s.user_id
               AND e.entity_id = s.entity_id
               AND e.created_at > s.created_at
           )
         ORDER BY s.created_at DESC`,
      );

      res.json({ sessions: result.rows || [] });
    } catch (err: any) {
      console.error("Admin active-impersonation list error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to fetch active impersonation sessions",
      });
    }
  },
);

/**
 * Force-end an active impersonation session started by another admin.
 * Blacklists the impersonation JWT's jti (if one was recorded — sessions
 * started before this jti was added simply can't be force-revoked, only
 * marked ended here) and writes the same impersonation_end/impersonation_ended
 * pair that a self-service exit would (see handleAdminImpersonationExit in
 * api/routes/admin/users.ts), so the active list reflects it immediately.
 *
 * POST /api/admin/sessions/impersonations/:adminId/:targetUserId/end
 */
router.post(
  "/impersonations/:adminId/:targetUserId/end",
  [
    param("adminId").isUUID().withMessage("Invalid admin id"),
    param("targetUserId").isUUID().withMessage("Invalid target user id"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { adminId, targetUserId } = req.params;

      const startRow = await query(
        `SELECT s.id, s.created_at, s.metadata->'changes'->>'impersonationJti' AS jti
         FROM activity_logs s
         WHERE s.event_type = 'impersonation_start'
           AND s.user_id = $1
           AND s.entity_id = $2
           AND s.created_at > NOW() - INTERVAL '1 hour'
           AND NOT EXISTS (
             SELECT 1 FROM activity_logs e
             WHERE e.event_type = 'impersonation_end'
               AND e.user_id = $1
               AND e.entity_id = $2
               AND e.created_at > s.created_at
           )
         ORDER BY s.created_at DESC
         LIMIT 1`,
        [adminId, targetUserId],
      );

      if (startRow.rows.length === 0) {
        res.status(404).json({
          error: "No active impersonation session found for this admin/user pair",
        });
        return;
      }

      const jti = startRow.rows[0].jti as string | null;
      if (jti) {
        await tokenBlacklistService.revokeByJti(jti, targetUserId);
      }

      const [adminRow, targetRow] = await Promise.all([
        query("SELECT email FROM users WHERE id = $1", [adminId]),
        query("SELECT email FROM users WHERE id = $1", [targetUserId]),
      ]);
      const adminEmail = adminRow.rows[0]?.email || adminId;
      const targetEmail = targetRow.rows[0]?.email || targetUserId;

      await logActivity(
        {
          userId: adminId,
          eventType: "impersonation_end",
          entityType: "user",
          entityId: targetUserId,
          message: `Impersonation of ${targetEmail} by ${adminEmail} was forcibly ended by ${req.user?.email || "another admin"}`,
          status: "warning",
          metadata: {
            forced_by_admin_id: req.user?.id,
            forced_by_admin_email: req.user?.email,
            jti_revoked: Boolean(jti),
          },
        },
        req,
      );

      await logActivity(
        {
          userId: targetUserId,
          eventType: "impersonation_ended",
          entityType: "user",
          entityId: adminId,
          message: `Admin access to your account by ${adminEmail} was ended by another administrator`,
          status: "info",
          metadata: {
            admin_user_id: adminId,
            forced_by_admin_id: req.user?.id,
          },
        },
        req,
      );

      res.json({ message: "Impersonation session ended", jtiRevoked: Boolean(jti) });
    } catch (err: any) {
      console.error("Admin force-end impersonation error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to end impersonation session",
      });
    }
  },
);

/**
 * Staff-online rollup for the /admin/system/staff-sessions oversight page:
 * every admin with ≥1 non-revoked session, grouped per staff member with
 * per-session device detail (browser/OS/IP/user-agent), sign-in time and
 * last activity.
 *
 * Deliberately does NOT filter on user_sessions.expires_at (unlike the
 * dashboard staff_online card's loadPresence query in
 * adminDashboardWidgetService.ts): expires_at is written once at issue
 * time and never updated when /me and /refresh re-sign the same jti with
 * a sliding TTL, so it drifts into the past for live long-lived sessions
 * (see git-docs/features/session-management.md). revoked_at-only
 * semantics (same as listSessions) keep actively-online admins visible;
 * staleness is communicated via lastActiveAt/activeNow instead. Note
 * last_active_at granularity is ±5 min because touchSession throttles
 * writes.
 *
 * Platform-global by precedent — admins are platform identity resources,
 * not org-scoped (no endpoint on this router scopes by organization_id).
 *
 * GET /api/admin/sessions/staff-online
 */
router.get("/staff-online", async (req: AuthenticatedRequest, res: Response) => {
  try {
    const viewer = {
      userId: req.user?.id ?? null,
      currentSessionId: req.auth?.jti ?? null,
    };

    const [rollupResult, sessionRowsResult, staffCountResult] = await Promise.all([
      // (A) per-staff rollup (non-revoked sessions only)
      query(
        `SELECT u.id, u.name, u.email, u.status,
                COUNT(s.id)::int AS session_count,
                MIN(s.created_at) AS earliest_session_at,
                MAX(s.last_active_at) AS latest_activity_at,
                MAX(s.last_active_at) > NOW() - INTERVAL '15 minutes' AS active_now
         FROM users u
         JOIN user_sessions s ON s.user_id = u.id
         WHERE u.role = 'admin' AND s.revoked_at IS NULL
         GROUP BY u.id, u.name, u.email, u.status
         ORDER BY latest_activity_at DESC
         LIMIT 100`,
      ),
      // (B) per-session detail rows, newest activity first (≤20 per staff)
      query(
        `SELECT u.id AS staff_id, s.id AS session_id, s.browser, s.os,
                s.ip_address, s.user_agent, s.last_active_at, s.created_at
         FROM users u
         JOIN LATERAL (
           SELECT id, browser, os, ip_address, user_agent, last_active_at, created_at
           FROM user_sessions
           WHERE user_id = u.id AND revoked_at IS NULL
           ORDER BY last_active_at DESC
           LIMIT 20
         ) s ON true
         WHERE u.role = 'admin'
         ORDER BY s.last_active_at DESC`,
      ),
      // (C) total admin headcount (incl. admins with zero active sessions)
      query(`SELECT COUNT(*)::int AS total FROM users WHERE role = 'admin'`),
    ]);

    const sessionsByStaff = new Map<string, any[]>();
    for (const row of sessionRowsResult.rows || []) {
      const list = sessionsByStaff.get(row.staff_id) ?? [];
      list.push({
        id: row.session_id,
        browser: row.browser ?? null,
        os: row.os ?? null,
        ipAddress: row.ip_address ?? null,
        userAgent: row.user_agent ?? null,
        lastActiveAt: row.last_active_at,
        createdAt: row.created_at,
      });
      sessionsByStaff.set(row.staff_id, list);
    }

    const staff = (rollupResult.rows || []).map((row: any) => ({
      id: row.id,
      name: row.name ?? null,
      email: row.email,
      role: "admin",
      status: row.status ?? "active",
      isSelf: row.id === viewer.userId,
      sessionCount: row.session_count ?? 0,
      earliestSessionAt: row.earliest_session_at,
      latestActivityAt: row.latest_activity_at,
      activeNow: Boolean(row.active_now),
      sessions: sessionsByStaff.get(row.id) ?? [],
    }));

    const summary = {
      activeInLast15Minutes: staff.filter((member) => member.activeNow).length,
      staffWithActiveSessions: staff.length,
      totalActiveSessions: staff.reduce((sum, member) => sum + (member.sessionCount ?? 0), 0),
      totalStaff: staffCountResult.rows[0]?.total ?? 0,
    };

    res.json({ staff, summary, viewer });
  } catch (err: any) {
    console.error("Admin staff-online rollup error:", err);
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to load staff online data",
    });
  }
});

/**
 * List a user's active (non-revoked) sessions.
 * GET /api/admin/sessions/:userId
 */
router.get(
  "/:userId",
  [param("userId").isUUID().withMessage("Invalid user id")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const sessions = await listSessions(req.params.userId);
      res.json({ sessions });
    } catch (err: any) {
      console.error("Admin session list error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to list sessions" });
    }
  },
);

/**
 * Force-revoke a single session (device) belonging to a user.
 * DELETE /api/admin/sessions/:userId/:sessionId
 */
router.delete(
  "/:userId/:sessionId",
  [
    param("userId").isUUID().withMessage("Invalid user id"),
    param("sessionId").isUUID().withMessage("Invalid session id"),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { userId, sessionId } = req.params;
      const userResult = await query("SELECT email FROM users WHERE id = $1", [userId]);
      if (userResult.rows.length === 0) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      // No currentJti: an admin revoking someone else's session is never
      // revoking "its own current session" — that guard only applies to
      // self-service revocation in api/routes/auth.ts.
      await revokeSession(userId, sessionId);

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "auth.session_revoked",
            entityType: "user",
            entityId: userId,
            message: `Admin ${req.user.email} force-revoked a session for ${userResult.rows[0].email}`,
            status: "warning",
            metadata: { targetUserId: userId, sessionId },
          },
          req,
        );
      }

      res.json({ message: "Session revoked" });
    } catch (err: any) {
      if (err instanceof SessionNotFoundError) {
        res.status(404).json({ error: err.message });
        return;
      }
      if (err instanceof CannotRevokeCurrentSessionError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error("Admin session revoke error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to revoke session" });
    }
  },
);

/**
 * Force-revoke every session for a user (e.g. compromised-account response).
 * DELETE /api/admin/sessions/:userId
 */
router.delete(
  "/:userId",
  [param("userId").isUUID().withMessage("Invalid user id")],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { userId } = req.params;
      const userResult = await query("SELECT email FROM users WHERE id = $1", [userId]);
      if (userResult.rows.length === 0) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      // No currentJti passed => no exclusion => revokes literally every
      // tracked session for this user (see revokeAllOtherSessions's jsdoc).
      const revokedCount = await revokeAllOtherSessions(userId);

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "auth.session_revoked",
            entityType: "user",
            entityId: userId,
            message: `Admin ${req.user.email} force-revoked all ${revokedCount} session(s) for ${userResult.rows[0].email}`,
            status: "warning",
            metadata: { targetUserId: userId, revokedCount, bulk: true },
          },
          req,
        );
      }

      res.json({ message: "All sessions revoked", revokedCount });
    } catch (err: any) {
      console.error("Admin bulk session revoke error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to revoke sessions" });
    }
  },
);

export default router;
