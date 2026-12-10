/**
 * Admin API Key visibility + management routes.
 *
 * NOT mounted anywhere yet — this file is net new. Zero admin routes touched
 * user_api_keys before this. Mount with (see coordinator report):
 *   import apiKeysRouter from "./apiKeys.js";
 *   router.use("/api-keys", apiKeysRouter);
 * in api/routes/admin/index.ts.
 */
import express, { type Request, type Response } from "express";
import { body, param, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { query } from "../../lib/database.js";
import { logActivity } from "../../services/activityLogger.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  getRateLimitOverrideForApiKey,
  upsertRateLimitOverrideForApiKey,
  deleteRateLimitOverrideForApiKey,
  type ApiKeyRateLimitOverride,
} from "../../services/apiKeyRateLimitOverrideService.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

function serializeOverride(override: ApiKeyRateLimitOverride) {
  return {
    ...override,
    expiresAt: override.expiresAt ? override.expiresAt.toISOString() : null,
    createdAt: override.createdAt.toISOString(),
    updatedAt: override.updatedAt.toISOString(),
  };
}

/**
 * GET /api/admin/api-keys?search=&active=&limit=&offset=
 * Admin visibility into every API key: owning user/org, request volume,
 * active status.
 */
router.get("/", async (req: Request, res: Response) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const activeFilter = typeof req.query.active === "string" ? req.query.active : undefined;
    const limit = Math.min(Math.max(Number(req.query.limit ?? 50), 1), 200);
    const offset = Math.max(Number(req.query.offset ?? 0), 0);

    const conditions: string[] = [];
    const params: any[] = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(ak.key_name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR org.name ILIKE $${params.length})`,
      );
    }
    if (activeFilter === "true" || activeFilter === "false") {
      params.push(activeFilter === "true");
      conditions.push(`ak.active = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countResult = await query(
      `SELECT COUNT(*)::int AS total
       FROM user_api_keys ak
       LEFT JOIN users u ON u.id = ak.user_id
       LEFT JOIN organizations org ON org.id = ak.organization_id
       ${whereClause}`,
      params,
    );
    const total = countResult.rows[0]?.total ?? 0;

    const listParams = [...params, limit, offset];
    const result = await query(
      `SELECT
         ak.id, ak.key_prefix, ak.key_name, ak.active, ak.last_used_at, ak.expires_at,
         ak.created_at, ak.request_count_total,
         ak.user_id, u.email AS user_email, u.name AS user_name,
         ak.organization_id, org.name AS organization_name
       FROM user_api_keys ak
       LEFT JOIN users u ON u.id = ak.user_id
       LEFT JOIN organizations org ON org.id = ak.organization_id
       ${whereClause}
       ORDER BY ak.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const keys = result.rows.map((row) => ({
      id: row.id,
      keyPrefix: row.key_prefix,
      name: row.key_name,
      active: row.active,
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      requestCountTotal: Number(row.request_count_total ?? 0),
      userId: row.user_id,
      userEmail: row.user_email ?? null,
      userName: row.user_name ?? null,
      organizationId: row.organization_id ?? null,
      organizationName: row.organization_name ?? null,
    }));

    res.json({ success: true, keys, pagination: { total, limit, offset } });
  } catch (error) {
    console.error("Failed to list API keys:", error);
    res.status(500).json({ success: false, error: "Failed to list API keys" });
  }
});

/**
 * GET /api/admin/api-keys/:id
 */
router.get(
  "/:id",
  [param("id").isUUID()],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const result = await query(
        `SELECT
           ak.id, ak.key_prefix, ak.key_name, ak.permissions, ak.active, ak.last_used_at,
           ak.expires_at, ak.created_at, ak.request_count_total,
           ak.user_id, u.email AS user_email, u.name AS user_name,
           ak.organization_id, org.name AS organization_name
         FROM user_api_keys ak
         LEFT JOIN users u ON u.id = ak.user_id
         LEFT JOIN organizations org ON org.id = ak.organization_id
         WHERE ak.id = $1`,
        [req.params.id],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: "API key not found" });
      }

      const row = result.rows[0];
      const override = await getRateLimitOverrideForApiKey(row.id);

      res.json({
        success: true,
        key: {
          id: row.id,
          keyPrefix: row.key_prefix,
          name: row.key_name,
          permissions: row.permissions,
          active: row.active,
          lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
          expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
          requestCountTotal: Number(row.request_count_total ?? 0),
          userId: row.user_id,
          userEmail: row.user_email ?? null,
          userName: row.user_name ?? null,
          organizationId: row.organization_id ?? null,
          organizationName: row.organization_name ?? null,
        },
        rateLimitOverride: override ? serializeOverride(override) : null,
      });
    } catch (error) {
      console.error("Failed to get API key:", error);
      res.status(500).json({ success: false, error: "Failed to get API key" });
    }
  },
);

/**
 * POST /api/admin/api-keys/:id/revoke
 * Flips the existing `active` column to false — no schema change needed.
 */
router.post(
  "/:id/revoke",
  [param("id").isUUID()],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const result = await query(
        `UPDATE user_api_keys SET active = false, updated_at = NOW() WHERE id = $1 RETURNING id, key_name, user_id`,
        [req.params.id],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: "API key not found" });
      }

      const revoked = result.rows[0];

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "api_key.revoke",
            entityType: "api_key",
            entityId: revoked.id,
            message: `Admin revoked API key "${revoked.key_name}"`,
            status: "success",
            metadata: { targetUserId: revoked.user_id },
          },
          req,
        );
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error("Failed to revoke API key:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to revoke API key" });
    }
  },
);

// ============================================================================
// PER-API-KEY RATE LIMIT OVERRIDES
// ============================================================================

router.put(
  "/:id/rate-limit-override",
  [
    param("id").isUUID(),
    body("maxRequests").isInt({ min: 1 }),
    body("windowMinutes").isInt({ min: 1 }),
    body("reason").optional().isString().isLength({ max: 500 }),
    body("expiresAt").optional().isISO8601(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const keyCheck = await query("SELECT id FROM user_api_keys WHERE id = $1", [req.params.id]);
      if (keyCheck.rows.length === 0) {
        return res.status(404).json({ success: false, error: "API key not found" });
      }

      const { maxRequests, windowMinutes, reason, expiresAt } = req.body;
      const expiresDate = expiresAt ? new Date(expiresAt) : null;

      const override = await upsertRateLimitOverrideForApiKey({
        apiKeyId: req.params.id,
        maxRequests: Number(maxRequests),
        windowMs: Number(windowMinutes) * 60 * 1000,
        reason: reason ?? null,
        createdBy: req.user?.id ?? null,
        expiresAt: expiresDate,
      });

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "rate_limit_override_upsert",
            entityType: "api_key",
            entityId: req.params.id,
            message: `Updated rate limit override for API key ${req.params.id}`,
            status: "success",
            metadata: {
              maxRequests: Number(maxRequests),
              windowMinutes: Number(windowMinutes),
              reason: reason ?? null,
              expiresAt: expiresDate ? expiresDate.toISOString() : null,
            },
          },
          req,
        );
      }

      res.json({ success: true, override: serializeOverride(override) });
    } catch (error) {
      console.error("Failed to upsert API key rate limit override:", error);
      res.status(500).json({ success: false, error: "Failed to save API key override" });
    }
  },
);

router.delete(
  "/:id/rate-limit-override",
  [param("id").isUUID()],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const removed = await deleteRateLimitOverrideForApiKey(req.params.id);
      if (!removed) {
        return res.status(404).json({ success: false, error: "Override not found" });
      }

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "rate_limit_override_delete",
            entityType: "api_key",
            entityId: req.params.id,
            message: `Deleted rate limit override for API key ${req.params.id}`,
            status: "success",
          },
          req,
        );
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete API key rate limit override:", error);
      res.status(500).json({ success: false, error: "Failed to delete API key override" });
    }
  },
);

export default router;
