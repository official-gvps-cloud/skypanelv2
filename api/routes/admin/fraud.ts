import express, { type Request, type Response } from "express";
import { body, param, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { query, transaction } from "../../lib/database.js";
import { logActivity } from "../../services/activityLogger.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import { setPlatformSetting } from "../../services/platformSettingsService.js";
import { FraudLabsProService, invalidateFraudLabsProSettingsCache } from "../../services/fraudLabsProService.js";
import {
  TrustedIpConflictError,
  clearFraudIpDecisionCache,
  deleteFraudIpDecision,
  getActiveFraudIpDecision,
  getFraudIpDecisionById,
  listFraudIpDecisionsPage,
  persistFlpBlock,
  upsertAdminFraudIpDecision,
  type FraudIpDecision,
} from "../../services/fraudIpDecisionService.js";
import { isValidIP, sanitizeIP } from "../../lib/ipDetection.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

function serializeDecision(decision: FraudIpDecision) {
  return {
    ...decision,
    expiresAt: decision.expiresAt ? decision.expiresAt.toISOString() : null,
    createdAt: decision.createdAt.toISOString(),
    updatedAt: decision.updatedAt.toISOString(),
  };
}

router.get("/config", async (_req: Request, res: Response) => {
  try {
    const settings = await FraudLabsProService.getEffectiveSettings();
    res.json({ config: settings });
  } catch (error) {
    console.error("Failed to load FraudLabsPro config:", error);
    res.status(500).json({ error: "Failed to load FraudLabsPro config" });
  }
});

router.put(
  "/config",
  [
    body("enabled").isBoolean(),
    body("rejectScore").isInt({ min: 0, max: 100 }),
    body("rejectVpn").isBoolean(),
    body("rejectProxy").isBoolean(),
    body("rejectTor").isBoolean(),
    body("rejectDisposableEmail").isBoolean(),
    body("flaggedPaymentAction").optional().isIn(["deny", "suspend"]),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { enabled, rejectScore, rejectVpn, rejectProxy, rejectTor, rejectDisposableEmail, flaggedPaymentAction } = req.body;
      const value = {
        enabled: Boolean(enabled),
        rejectScore: Number(rejectScore),
        rejectVpn: Boolean(rejectVpn),
        rejectProxy: Boolean(rejectProxy),
        rejectTor: Boolean(rejectTor),
        rejectDisposableEmail: Boolean(rejectDisposableEmail),
        flaggedPaymentAction: flaggedPaymentAction === "suspend" ? "suspend" : "deny",
      };

      await setPlatformSetting("fraudlabspro", value);
      invalidateFraudLabsProSettingsCache();

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "platform_settings.update",
            entityType: "platform_settings",
            entityId: "fraudlabspro",
            message: "Updated FraudLabsPro configuration",
            status: "success",
            metadata: value,
          },
          req,
        );
      }

      res.json({ config: value });
    } catch (error: any) {
      console.error("Failed to update FraudLabsPro config:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update FraudLabsPro config" });
    }
  },
);

router.get("/abuse-risk", async (req: Request, res: Response) => {
  try {
    const userId = typeof req.query.userId === "string" ? req.query.userId : null;
    const organizationId = typeof req.query.organizationId === "string" ? req.query.organizationId : null;

    if (!userId && !organizationId) {
      return res.status(400).json({ error: "userId or organizationId is required" });
    }

    const risk = await FraudLabsProService.evaluateAbuseRisk({ userId, organizationId });
    res.json({
      fraud_checks_24h: risk.fraudChecks,
      rate_limit_events_24h: risk.rateLimitEvents,
      window_hours: risk.windowHours,
    });
  } catch (error) {
    console.error("Failed to load abuse risk:", error);
    res.status(500).json({ error: "Failed to load abuse risk" });
  }
});

router.get("/stats/summary", async (_req: Request, res: Response) => {
  try {
    const [totals, byType, today] = await Promise.all([
      query(
        `SELECT
           COUNT(*)::int AS total_checks,
           COUNT(*) FILTER (WHERE action_taken = 'allowed')::int AS allowed,
           COUNT(*) FILTER (WHERE action_taken = 'flagged')::int AS flagged,
           COUNT(*) FILTER (WHERE action_taken = 'blocked')::int AS blocked,
           COALESCE(AVG(score), 0)::float AS avg_score
         FROM fraud_checks`,
      ),
      query(
        `SELECT check_type,
                COUNT(*)::int AS count,
                COUNT(*) FILTER (WHERE action_taken = 'blocked')::int AS blocked,
                COUNT(*) FILTER (WHERE action_taken = 'flagged')::int AS flagged,
                COUNT(*) FILTER (WHERE action_taken = 'allowed')::int AS allowed
         FROM fraud_checks
         GROUP BY check_type
         ORDER BY check_type`,
      ),
      query(
        `SELECT
           COUNT(*)::int AS today_checks,
           COUNT(*) FILTER (WHERE action_taken = 'blocked')::int AS today_blocked,
           COUNT(*) FILTER (WHERE check_type = 'registration')::int AS today_registration,
           COUNT(*) FILTER (WHERE check_type = 'payment')::int AS today_payment
         FROM fraud_checks
         WHERE created_at >= date_trunc('day', NOW())`,
      ),
    ]);

    const totalRow = totals.rows[0] ?? {};
    const todayRow = today.rows[0] ?? {};
    res.json({
      stats: {
        total_checks: totalRow.total_checks ?? 0,
        allowed: totalRow.allowed ?? 0,
        flagged: totalRow.flagged ?? 0,
        blocked: totalRow.blocked ?? 0,
        avg_score: Number(totalRow.avg_score ?? 0),
        today_checks: todayRow.today_checks ?? 0,
        today_blocked: todayRow.today_blocked ?? 0,
        today_registration: todayRow.today_registration ?? 0,
        today_payment: todayRow.today_payment ?? 0,
      },
      by_type: byType.rows,
    });
  } catch (error) {
    console.error("Failed to load fraud-check summary:", error);
    res.status(500).json({ error: "Failed to load fraud-check summary" });
  }
});

router.get("/ip-decisions", async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 25) || 25, 1), 200);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : null;
    const decisionRaw = typeof req.query.decision === "string" ? req.query.decision.trim() : null;
    const originRaw = typeof req.query.origin === "string" ? req.query.origin.trim() : null;
    const decision = decisionRaw === "trusted" || decisionRaw === "blocked" ? decisionRaw : null;
    const origin = originRaw === "manual" || originRaw === "fraudlabspro" ? originRaw : null;

    const page = await listFraudIpDecisionsPage({ limit, offset, q, decision, origin });
    res.json({
      success: true,
      decisions: page.decisions.map(serializeDecision),
      pagination: { total: page.total, limit, offset },
      summary: page.summary,
    });
  } catch (error) {
    console.error("Failed to list FraudLabsPro IP decisions:", error);
    res.status(500).json({ success: false, error: "Failed to load IP decisions" });
  }
});

router.post(
  "/ip-decisions",
  [
    body("ipAddress")
      .isString()
      .custom((value) => isValidIP(sanitizeIP(value)))
      .withMessage("A valid IPv4 or IPv6 address is required"),
    body("decision").isIn(["trusted", "blocked"]),
    body("reason").optional({ nullable: true }).isString().isLength({ max: 500 }),
    body("expiresAt").optional({ nullable: true }).isISO8601(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const decision = await upsertAdminFraudIpDecision({
        ipAddress: req.body.ipAddress,
        decision: req.body.decision,
        reason: req.body.reason ?? null,
        createdBy: req.user?.id ?? null,
        expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
      });

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "fraud.ip_decision_upsert",
            entityType: "fraud_ip_decision",
            entityId: decision.id,
            message: `Set ${decision.decision} FraudLabsPro IP decision for ${decision.ipAddress}`,
            status: "success",
            metadata: {
              ipAddress: decision.ipAddress,
              decision: decision.decision,
              origin: decision.origin,
              reason: decision.reason,
            },
          },
          req,
        );
      }

      res.json({ success: true, decision: serializeDecision(decision) });
    } catch (error: any) {
      console.error("Failed to save FraudLabsPro IP decision:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to save IP decision" });
    }
  },
);

router.patch(
  "/ip-decisions/:id",
  [
    param("id").isUUID(),
    body("decision").optional().isIn(["trusted", "blocked"]),
    body("reason").optional({ nullable: true }).isString().isLength({ max: 500 }),
    body("expiresAt").optional({ nullable: true }).isISO8601(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const existing = await getFraudIpDecisionById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, error: "IP decision not found" });
      }

      const decision = await upsertAdminFraudIpDecision({
        ipAddress: existing.ipAddress,
        decision: req.body.decision ?? existing.decision,
        reason: req.body.reason !== undefined ? req.body.reason : existing.reason,
        createdBy: req.user?.id ?? existing.createdBy,
        expiresAt: req.body.expiresAt !== undefined
          ? (req.body.expiresAt ? new Date(req.body.expiresAt) : null)
          : existing.expiresAt,
        fraudCheckId: existing.fraudCheckId,
      });

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "fraud.ip_decision_upsert",
            entityType: "fraud_ip_decision",
            entityId: decision.id,
            message: `Updated ${decision.decision} FraudLabsPro IP decision for ${decision.ipAddress}`,
            status: "success",
            metadata: {
              ipAddress: decision.ipAddress,
              decision: decision.decision,
              origin: decision.origin,
              reason: decision.reason,
            },
          },
          req,
        );
      }

      res.json({ success: true, decision: serializeDecision(decision) });
    } catch (error: any) {
      console.error("Failed to update FraudLabsPro IP decision:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update IP decision" });
    }
  },
);

router.delete(
  "/ip-decisions/:id",
  [param("id").isUUID()],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const removed = await deleteFraudIpDecision(req.params.id);
      if (!removed) {
        return res.status(404).json({ success: false, error: "IP decision not found" });
      }

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "fraud.ip_decision_delete",
            entityType: "fraud_ip_decision",
            entityId: removed.id,
            message: `Removed ${removed.decision} FraudLabsPro IP decision for ${removed.ipAddress}`,
            status: "success",
            metadata: {
              ipAddress: removed.ipAddress,
              decision: removed.decision,
              origin: removed.origin,
            },
          },
          req,
        );
      }

      res.json({ success: true, decision: serializeDecision(removed) });
    } catch (error) {
      console.error("Failed to delete FraudLabsPro IP decision:", error);
      res.status(500).json({ success: false, error: "Failed to delete IP decision" });
    }
  },
);

router.get("/", async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 50) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);
    const status = typeof req.query.status === "string" ? req.query.status.trim() : null;
    const checkType = typeof req.query.check_type === "string" ? req.query.check_type.trim() : null;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : null;
    const scoreMin = req.query.score_min !== undefined ? Number(req.query.score_min) : null;

    const filters: string[] = [];
    const params: unknown[] = [];

    if (status) {
      params.push(status);
      filters.push(`fc.action_taken = $${params.length}`);
    }
    if (checkType) {
      params.push(checkType);
      filters.push(`fc.check_type = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      filters.push(`(
        fc.ip_address::text ILIKE $${params.length}
        OR COALESCE(fc.email, '') ILIKE $${params.length}
        OR COALESCE(fc.fraudlabspro_id, '') ILIKE $${params.length}
        OR COALESCE(u.email, '') ILIKE $${params.length}
      )`);
    }
    if (scoreMin !== null && Number.isFinite(scoreMin)) {
      params.push(scoreMin);
      filters.push(`fc.score >= $${params.length}`);
    }

    const where = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";

    const countResult = await query(
      `SELECT COUNT(*)::int AS total
       FROM fraud_checks fc
       LEFT JOIN users u ON u.id = fc.user_id
       ${where}`,
      params,
    );

    const listParams = [...params, limit, offset];
    const listResult = await query(
      `SELECT fc.id, fc.user_id, fc.organization_id, fc.check_type, fc.ip_address::text AS ip_address,
              fc.email, fc.amount, fc.currency, fc.score, fc.status, fc.action_taken, fc.initial_action,
              fc.is_vpn, fc.is_proxy, fc.is_tor, fc.is_disposable_email, fc.fraudlabspro_id,
              fc.decision_reason, fc.payment_order_id, fc.reviewed_by, fc.reviewed_at, fc.review_reason,
              fc.created_at, u.email AS user_email, u.name AS user_name, o.name AS organization_name
       FROM fraud_checks fc
       LEFT JOIN users u ON u.id = fc.user_id
       LEFT JOIN organizations o ON o.id = fc.organization_id
       ${where}
       ORDER BY fc.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    res.json({
      checks: listResult.rows,
      total: countResult.rows[0]?.total ?? 0,
    });
  } catch (error) {
    console.error("Failed to list fraud checks:", error);
    res.status(500).json({ error: "Failed to load fraud checks" });
  }
});

router.get("/:id", async (req: Request, res: Response) => {
  try {
    const check = await FraudLabsProService.getCheckById(req.params.id);
    if (!check) {
      return res.status(404).json({ error: "Fraud check not found" });
    }
    if (check.ip_address) {
      check.ip_decision = await getActiveFraudIpDecision(String(check.ip_address));
    }
    res.json({ check });
  } catch (error) {
    console.error("Failed to load fraud check:", error);
    res.status(500).json({ error: "Failed to load fraud check" });
  }
});

router.post(
  "/:id/review",
  [
    param("id").isUUID(),
    body("action").isIn(["allow", "block", "trust"]),
    body("reason").optional({ nullable: true }).isString().isLength({ min: 1, max: 500 }),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const action = req.body.action as "allow" | "block" | "trust";
      const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
      if (!reason) {
        return res.status(400).json({ error: "A review reason is required" });
      }

      const check = await FraudLabsProService.getCheckById(req.params.id);
      if (!check) {
        return res.status(404).json({ error: "Fraud check not found" });
      }

      const ip = check.ip_address ? String(check.ip_address) : null;
      const reviewerId = req.user?.id ?? null;
      const nextAction = action === "block" ? "blocked" : "allowed";

      if (action === "block") {
        if (!ip) {
          return res.status(400).json({ error: "This check has no IP to block" });
        }
        try {
          await persistFlpBlock({
            ipAddress: ip,
            reason,
            riskCategory: "fraud",
            fraudCheckId: check.id,
            createdBy: reviewerId,
          });
        } catch (error) {
          if (error instanceof TrustedIpConflictError) {
            return res.status(409).json({
              error: error.message,
              code: error.code,
            });
          }
          throw error;
        }
      }

      if (action === "trust") {
        if (!ip) {
          return res.status(400).json({ error: "This check has no IP to trust" });
        }
        await upsertAdminFraudIpDecision({
          ipAddress: ip,
          decision: "trusted",
          reason,
          fraudCheckId: check.id,
          createdBy: reviewerId,
        });
      }

      await transaction(async (client) => {
        await client.query(
          `UPDATE fraud_checks
           SET action_taken = $2,
               reviewed_by = $3,
               reviewed_at = NOW(),
               review_reason = $4
           WHERE id = $1`,
          [check.id, nextAction, reviewerId, reason],
        );

        if (action === "allow") {
          const deleted = await client.query(
            `DELETE FROM fraud_ip_decisions
             WHERE fraud_check_id = $1
               AND decision = 'blocked'
               AND origin = 'fraudlabspro'
             RETURNING ip_address::text AS ip_address`,
            [check.id],
          );
          for (const row of deleted.rows) {
            clearFraudIpDecisionCache(row.ip_address);
          }
        }
      });

      if (check.fraudlabspro_id) {
        await FraudLabsProService.submitFeedback(
          check.fraudlabspro_id,
          action === "block" ? "REJECT" : "APPROVE",
          reason,
        ).catch((err) => console.warn("FraudLabsPro review feedback failed:", err));
      }

      if (reviewerId) {
        await logActivity(
          {
            userId: reviewerId,
            organizationId: req.user?.organizationId ?? null,
            eventType: "fraud_check.override",
            entityType: "fraud_check",
            entityId: check.id,
            message: `FraudLabsPro review ${action} for ${ip || check.id}`,
            status: "success",
            metadata: {
              action,
              reason,
              ip,
              fraudlabsproId: check.fraudlabspro_id ?? null,
            },
          },
          req,
        );
      }

      const updated = await FraudLabsProService.getCheckById(check.id);
      if (updated?.ip_address) {
        updated.ip_decision = await getActiveFraudIpDecision(String(updated.ip_address));
      }
      res.json({ check: updated });
    } catch (error: any) {
      console.error("Failed to review fraud check:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to review fraud check" });
    }
  },
);

export default router;
