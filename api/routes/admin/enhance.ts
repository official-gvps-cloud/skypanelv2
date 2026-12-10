import express, { type Request, type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionById } from "../../lib/hostingEnhanceOrg.js";
import { query } from "../../lib/database.js";
import { EnhanceToggleService } from "../../services/enhanceToggle.js";
import { EnhanceService } from "../../services/enhanceService.js";
import { logActivity } from "../../services/activityLogger.js";
import { config } from "../../config/index.js";
import { HostingBillingService } from "../../services/hostingBillingService.js";
import { RefundService } from "../../services/refundService.js";
import { sendHostingAdminActionEmail } from "../../services/emailService.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  decideHostingSyncUpdate,
  describeEnhanceLookupError,
  mergeHostingSettings,
  presentAdminHostingSubscription,
} from "../../lib/hostingSubscriptionStatus.js";

const router = express.Router();

async function notifySubscriptionOwnerOfAdminAction(
  subscriptionId: string,
  action: "suspended" | "unsuspended" | "updated",
  reason?: string | null,
): Promise<void> {
  const sub = await getHostingSubscriptionById(subscriptionId);
  if (!sub?.created_by) return;

  const userRes = await query(`SELECT email, name FROM users WHERE id = $1`, [
    sub.created_by,
  ]);
  const row = userRes.rows[0];
  const email = typeof row?.email === "string" ? row.email.trim() : "";
  if (!email) return;

  const displayName =
    typeof row?.name === "string" && row.name.trim().length > 0
      ? row.name.trim()
      : undefined;
  const domain =
    typeof sub.domain === "string" && sub.domain.trim().length > 0
      ? sub.domain.trim()
      : "your site";

  await sendHostingAdminActionEmail({
    to: email,
    displayName,
    domain,
    action,
    reason: reason ?? null,
  });
}

/**
 * Build the structured `hosting_plans.features` JSONB from a raw Enhance
 * Plan object. Shared by the bulk /plans/sync handler and the single-plan
 * resource/allowance/selection write routes below (both need to persist the
 * same shape locally after touching Enhance).
 */
function buildPlanFeatures(plan: any) {
  const resourcesMap: Record<string, { total?: number }> = {};
  if (Array.isArray(plan.resources)) {
    for (const r of plan.resources) {
      resourcesMap[r.name] = r.total !== undefined ? { total: r.total } : {};
    }
  }

  const allowancesList: string[] = [];
  if (Array.isArray(plan.allowances)) {
    for (const a of plan.allowances) {
      allowancesList.push(a.name);
    }
  }

  const selectionsMap: Record<string, string> = {};
  if (Array.isArray(plan.selections)) {
    for (const s of plan.selections) {
      selectionsMap[s.name] = s.value;
    }
  }

  return {
    planType: plan.planType || "shared",
    resources: resourcesMap,
    allowances: allowancesList,
    selections: selectionsMap,
    subscriptionsCount: plan.subscriptionsCount ?? 0,
    serverGroupIds: plan.serverGroupIds || [],
    allowedPhpVersions: plan.allowedPhpVersions || [],
    defaultPhpVersion: plan.defaultPhpVersion || null,
    allowedApps: Array.isArray(plan.allowedApps) ? plan.allowedApps : null,
    redisAllowed: plan.redisAllowed ?? false,
    persistentAppsAllowed: plan.persistentAppsAllowed ?? false,
    cgroupLimits: plan.cgroupLimits || null,
    fsQuotaLimit: plan.fsQuotaLimit || null,
    allowServerGroupSelection: plan.allowServerGroupSelection ?? false,
    createdAt: plan.createdAt || null,
  };
}

/**
 * Re-fetch a single plan from Enhance and refresh its local `features` JSONB.
 * Used after a resource/allowance/selection write so the local catalog (used
 * everywhere else in the admin UI) reflects the change immediately instead of
 * waiting for the next full /plans/sync.
 */
async function refreshLocalPlanFromEnhance(hostingPlanId: string, enhancePlanId: string) {
  const plan = await EnhanceService.getPlan(config.ENHANCE_MASTER_ORG_ID, enhancePlanId);
  const features = buildPlanFeatures(plan);
  const result = await query(
    `UPDATE hosting_plans SET features = $1, updated_at = now() WHERE id = $2 RETURNING *`,
    [JSON.stringify(features), hostingPlanId]
  );
  return result.rows[0];
}

router.use(authenticateToken, requireAdmin);

/**
 * GET /api/admin/enhance/status
 * Full status breakdown
 */
router.get("/status", async (_req: Request, res: Response) => {
  try {
    const status = await EnhanceToggleService.getStatus();
    res.json(status);
  } catch (error) {
    console.error("Failed to get enhance status:", error);
    res.status(500).json({ error: "Failed to get enhance status" });
  }
});

/**
 * PATCH /api/admin/enhance/status
 * Toggle runtime enabled state
 */
router.patch("/status", async (req: Request, res: Response) => {
  const { enabled } = req.body;
  const userId = (req as any).user?.id;

  if (typeof enabled !== "boolean") {
    return res.status(400).json({ error: "enabled must be a boolean" });
  }

  try {
    // Block disable if any active subscriptions exist
    if (!enabled) {
      const activeSubResult = await query(
        `SELECT COUNT(*)::int AS n
         FROM hosting_subscriptions
         WHERE status IN ('provisioning','active','suspended')`
      );
      const activeSubscriptionCount = activeSubResult.rows[0]?.n ?? 0;

      if (activeSubscriptionCount > 0) {
        await logActivity({
          userId,
          eventType: "enhance.toggle.disable_attempt_blocked",
          entityType: "platform_integration",
          entityId: "enhance",
          message: `Attempted to disable Enhance hosting while ${activeSubscriptionCount} subscription(s) still active`,
          status: "error",
          metadata: { activeSubscriptionCount },
        });

        return res.status(409).json({
          error: `Cannot disable Enhance hosting while ${activeSubscriptionCount} subscription(s) are still active. Cancel or migrate them first.`,
          activeSubscriptionCount,
        });
      }
    }

    await EnhanceToggleService.setRuntimeEnabled(enabled, userId);
    const status = await EnhanceToggleService.getStatus();
    res.json(status);
  } catch (error: any) {
    console.error("Failed to update enhance status:", error);
    sendSafeErrorResponse(res, error, 400, { fallbackMessage: "Failed to update enhance status" });
  }
});

/**
 * POST /api/admin/enhance/status/test
 * Run health check
 */
router.post("/status/test", async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  try {
    const result = await EnhanceToggleService.runHealthCheck(userId);
    res.json(result);
  } catch (error: any) {
    console.error("Health check failed:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Health check failed" });
  }
});

/**
 * GET /api/admin/enhance/credentials
 * Admin-editable Enhance base URL / API key info. Never returns the raw key —
 * only whether one is set and where the effective value currently comes from.
 */
router.get("/credentials", async (_req: Request, res: Response) => {
  try {
    const info = await EnhanceToggleService.getCredentialsInfo();
    res.json(info);
  } catch (error) {
    console.error("Failed to get enhance credentials info:", error);
    res.status(500).json({ error: "Failed to get credentials info" });
  }
});

/**
 * PUT /api/admin/enhance/credentials
 * Set the admin-editable Enhance base URL and/or API key (platform_settings-
 * backed). Env vars remain the initial seed/fallback if this is never set.
 */
router.put("/credentials", async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  const { apiUrl, apiKey } = req.body || {};

  if (apiUrl !== undefined && (typeof apiUrl !== "string" || !apiUrl.trim())) {
    return res.status(400).json({ error: "apiUrl must be a non-empty string" });
  }
  if (apiKey !== undefined && (typeof apiKey !== "string" || !apiKey.trim())) {
    return res.status(400).json({ error: "apiKey must be a non-empty string" });
  }
  if (apiUrl === undefined && apiKey === undefined) {
    return res.status(400).json({ error: "Provide apiUrl and/or apiKey" });
  }

  try {
    const info = await EnhanceToggleService.setCredentials({ apiUrl, apiKey }, userId);
    res.json(info);
  } catch (error: any) {
    console.error("Failed to update enhance credentials:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update credentials" });
  }
});

/**
 * POST /api/admin/enhance/plans/sync
 * Sync plans from Enhance into local catalog
 */
router.post("/plans/sync", async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  try {
    console.log(`[EnhanceSync] Starting sync for master org: ${config.ENHANCE_MASTER_ORG_ID}`);
    const plans = await EnhanceService.getAllPlans(config.ENHANCE_MASTER_ORG_ID);
    console.log(`[EnhanceSync] Fetched ${plans.length} plans from Enhance`);

    const upserted: any[] = [];
    const seenIds = new Set<string>();

    if (plans.length === 0) {
      console.log(`[EnhanceSync] Enhance returned 0 plans — aborting sync to avoid data loss`);
      res.json({
        synced: 0,
        plans: [],
        warning: "Enhance returned 0 plans — verify your ENHANCE_MASTER_ORG_ID is correct and plans exist in your Enhance panel",
      });
      return;
    }

    for (const plan of plans) {
      // Enhance Plan.id is integer — store as string for varchar column
      const planId = String(plan.id);
      seenIds.add(planId);

      // Both shared and dedicated Enhance plan types are web hosting
      const serviceType = "web";
      const features = buildPlanFeatures(plan);

      const result = await query(
        `INSERT INTO hosting_plans (enhance_plan_id, name, description, features, service_type, price_monthly, is_active)
         VALUES ($1, $2, NULL, $3, $4, 0, true)
         ON CONFLICT (enhance_plan_id) DO UPDATE SET
           name = EXCLUDED.name,
           features = EXCLUDED.features,
           service_type = EXCLUDED.service_type,
           is_active = true,
           updated_at = now()
         RETURNING *`,
        [
          planId,
          plan.name || `Plan ${planId}`,
          JSON.stringify(features),
          serviceType,
        ]
      );
      upserted.push(result.rows[0]);
    }

    // Cleanup: hard-delete stale plans with no active subscriptions,
    // soft-deactivate stale plans that still have active subscriptions
    let deletedCount = 0;
    let deactivatedCount = 0;

    if (seenIds.size > 0) {
      const deleteResult = await query(
        `DELETE FROM hosting_plans
         WHERE enhance_plan_id IS NOT NULL
           AND NOT (enhance_plan_id = ANY($1))
           AND NOT EXISTS (
             SELECT 1 FROM hosting_subscriptions
             WHERE plan_id = hosting_plans.id AND status = 'active'
           )
         RETURNING id`,
        [Array.from(seenIds)]
      );
      deletedCount = deleteResult.rows.length;

      const deactivateResult = await query(
        `UPDATE hosting_plans SET is_active = false, updated_at = now()
         WHERE enhance_plan_id IS NOT NULL
           AND NOT (enhance_plan_id = ANY($1))
           AND EXISTS (
             SELECT 1 FROM hosting_subscriptions
             WHERE plan_id = hosting_plans.id AND status = 'active'
           )
         RETURNING id`,
        [Array.from(seenIds)]
      );
      deactivatedCount = deactivateResult.rows.length;
    }

    console.log(`[EnhanceSync] Synced ${upserted.length}, deleted ${deletedCount}, deactivated ${deactivatedCount}`);

    await logActivity({
      userId,
      eventType: "enhance.plans.sync",
      entityType: "platform_integration",
      entityId: "enhance",
      message: `Synced ${upserted.length} hosting plans from Enhance`,
      status: "success",
      metadata: { count: upserted.length, deleted: deletedCount, deactivated: deactivatedCount },
    });

    res.json({ synced: upserted.length, deleted: deletedCount, deactivated: deactivatedCount, plans: upserted });
  } catch (error: any) {
    console.error("Failed to sync enhance plans:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to sync plans" });
  }
});

/**
 * GET /api/admin/enhance/plans
 * List all local hosting plans (admin view)
 */
router.get("/plans", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT * FROM hosting_plans ORDER BY created_at DESC`
    );
    res.json({ plans: result.rows });
  } catch (error) {
    console.error("Failed to get enhance plans:", error);
    res.status(500).json({ error: "Failed to get plans" });
  }
});

/**
 * PUT /api/admin/enhance/plans/:id
 * Update local commercial fields for a plan
 */
router.put("/plans/:id", async (req: Request, res: Response) => {
  const { id } = req.params;
  const { price_monthly, is_active, service_type, trial_days } = req.body;

  try {
    const updates: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (price_monthly !== undefined) {
      updates.push(`price_monthly = $${paramIndex++}`);
      values.push(price_monthly);
    }
    if (is_active !== undefined) {
      updates.push(`is_active = $${paramIndex++}`);
      values.push(is_active);
    }
    if (service_type !== undefined) {
      updates.push(`service_type = $${paramIndex++}`);
      values.push(service_type);
    }
    if (trial_days !== undefined) {
      const days = Number.parseInt(String(trial_days), 10);
      if (!Number.isInteger(days) || days < 0) {
        return res.status(400).json({ error: "trial_days must be an integer >= 0" });
      }
      updates.push(`trial_days = $${paramIndex++}`);
      values.push(days);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: "No fields to update" });
    }

    updates.push(`updated_at = $${paramIndex++}`);
    values.push(new Date().toISOString());
    values.push(id);

    const result = await query(
      `UPDATE hosting_plans SET ${updates.join(", ")} WHERE id = $${paramIndex} RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Plan not found" });
    }

    res.json({ plan: result.rows[0] });
  } catch (error: any) {
    console.error("Failed to update plan:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update plan" });
  }
});

/**
 * Reseller-level plan resources / allowances / selections.
 * These edit the Enhance-side Plan object directly (they are the fine-grained
 * quotas/flags/config choices a plan offers), then refresh the local
 * `hosting_plans.features` JSONB so the rest of the admin UI reflects the
 * change immediately without waiting for the next full /plans/sync.
 */
async function getHostingPlanOrNotFound(id: string, res: Response): Promise<{ id: string; enhance_plan_id: string } | null> {
  const result = await query(`SELECT id, enhance_plan_id FROM hosting_plans WHERE id = $1`, [id]);
  if (result.rows.length === 0 || !result.rows[0].enhance_plan_id) {
    res.status(404).json({ error: "Plan not found or not linked to an Enhance plan" });
    return null;
  }
  return result.rows[0];
}

/**
 * POST /api/admin/enhance/plans/:id/resources
 * Create/set a resource quota (e.g. diskspace, mailboxes) on the plan.
 */
router.post("/plans/:id/resources", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;
  const { name, total } = req.body || {};

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "name is required" });
  }

  try {
    const plan = await getHostingPlanOrNotFound(id, res);
    if (!plan) return;

    await EnhanceService.createPlanResources(config.ENHANCE_MASTER_ORG_ID, plan.enhance_plan_id, [
      { name, total: typeof total === "number" ? total : undefined },
    ]);
    const updated = await refreshLocalPlanFromEnhance(plan.id, plan.enhance_plan_id);

    await logActivity({
      userId,
      eventType: "enhance.plan.resource.create",
      entityType: "hosting_plan",
      entityId: id,
      message: `Added resource '${name}' to plan`,
      status: "success",
      metadata: { name, total },
    });

    res.json({ plan: updated });
  } catch (error: any) {
    console.error("Failed to create plan resource:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create plan resource" });
  }
});

/**
 * PUT /api/admin/enhance/plans/:id/resources/:name
 * Update an existing resource quota on the plan.
 */
router.put("/plans/:id/resources/:name", async (req: Request, res: Response) => {
  const { id, name } = req.params;
  const userId = (req as any).user?.id;
  const { total } = req.body || {};

  try {
    const plan = await getHostingPlanOrNotFound(id, res);
    if (!plan) return;

    await EnhanceService.updatePlanResource(config.ENHANCE_MASTER_ORG_ID, plan.enhance_plan_id, name, {
      name,
      total: typeof total === "number" ? total : undefined,
    });
    const updated = await refreshLocalPlanFromEnhance(plan.id, plan.enhance_plan_id);

    await logActivity({
      userId,
      eventType: "enhance.plan.resource.update",
      entityType: "hosting_plan",
      entityId: id,
      message: `Updated resource '${name}' on plan`,
      status: "success",
      metadata: { name, total },
    });

    res.json({ plan: updated });
  } catch (error: any) {
    console.error("Failed to update plan resource:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update plan resource" });
  }
});

/**
 * POST /api/admin/enhance/plans/:id/allowances
 * Grant an allowance flag (e.g. "redis", "sshAccess") on the plan.
 */
router.post("/plans/:id/allowances", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;
  const { name } = req.body || {};

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "name is required" });
  }

  try {
    const plan = await getHostingPlanOrNotFound(id, res);
    if (!plan) return;

    await EnhanceService.createPlanAllowances(config.ENHANCE_MASTER_ORG_ID, plan.enhance_plan_id, [{ name }]);
    const updated = await refreshLocalPlanFromEnhance(plan.id, plan.enhance_plan_id);

    await logActivity({
      userId,
      eventType: "enhance.plan.allowance.create",
      entityType: "hosting_plan",
      entityId: id,
      message: `Added allowance '${name}' to plan`,
      status: "success",
      metadata: { name },
    });

    res.json({ plan: updated });
  } catch (error: any) {
    console.error("Failed to create plan allowance:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create plan allowance" });
  }
});

/**
 * DELETE /api/admin/enhance/plans/:id/allowances/:name
 * Revoke an allowance flag from the plan.
 */
router.delete("/plans/:id/allowances/:name", async (req: Request, res: Response) => {
  const { id, name } = req.params;
  const userId = (req as any).user?.id;

  try {
    const plan = await getHostingPlanOrNotFound(id, res);
    if (!plan) return;

    await EnhanceService.deletePlanAllowance(config.ENHANCE_MASTER_ORG_ID, plan.enhance_plan_id, name);
    const updated = await refreshLocalPlanFromEnhance(plan.id, plan.enhance_plan_id);

    await logActivity({
      userId,
      eventType: "enhance.plan.allowance.delete",
      entityType: "hosting_plan",
      entityId: id,
      message: `Removed allowance '${name}' from plan`,
      status: "success",
      metadata: { name },
    });

    res.json({ plan: updated });
  } catch (error: any) {
    console.error("Failed to delete plan allowance:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete plan allowance" });
  }
});

/**
 * POST /api/admin/enhance/plans/:id/selections
 * Set a selection (e.g. defaultPhpVersion) on the plan.
 */
router.post("/plans/:id/selections", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;
  const { name, value } = req.body || {};

  if (typeof name !== "string" || !name.trim() || typeof value !== "string") {
    return res.status(400).json({ error: "name and value are required" });
  }

  try {
    const plan = await getHostingPlanOrNotFound(id, res);
    if (!plan) return;

    await EnhanceService.createPlanSelections(config.ENHANCE_MASTER_ORG_ID, plan.enhance_plan_id, [{ name, value }]);
    const updated = await refreshLocalPlanFromEnhance(plan.id, plan.enhance_plan_id);

    await logActivity({
      userId,
      eventType: "enhance.plan.selection.create",
      entityType: "hosting_plan",
      entityId: id,
      message: `Set selection '${name}' on plan`,
      status: "success",
      metadata: { name, value },
    });

    res.json({ plan: updated });
  } catch (error: any) {
    console.error("Failed to create plan selection:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create plan selection" });
  }
});

/**
 * PUT /api/admin/enhance/plans/:id/selections/:name
 * Update an existing selection on the plan.
 */
router.put("/plans/:id/selections/:name", async (req: Request, res: Response) => {
  const { id, name } = req.params;
  const userId = (req as any).user?.id;
  const { value } = req.body || {};

  if (typeof value !== "string") {
    return res.status(400).json({ error: "value is required" });
  }

  try {
    const plan = await getHostingPlanOrNotFound(id, res);
    if (!plan) return;

    await EnhanceService.updatePlanSelection(config.ENHANCE_MASTER_ORG_ID, plan.enhance_plan_id, name, { name, value });
    const updated = await refreshLocalPlanFromEnhance(plan.id, plan.enhance_plan_id);

    await logActivity({
      userId,
      eventType: "enhance.plan.selection.update",
      entityType: "hosting_plan",
      entityId: id,
      message: `Updated selection '${name}' on plan`,
      status: "success",
      metadata: { name, value },
    });

    res.json({ plan: updated });
  } catch (error: any) {
    console.error("Failed to update plan selection:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update plan selection" });
  }
});

/**
 * DELETE /api/admin/enhance/plans/purge-orphans
 * Delete all hosting_plans rows that are orphaned (no enhance_plan_id) or inactive,
 * provided they have no active subscriptions.
 * Must be declared before /:id to avoid route conflict
 */
router.delete("/plans/purge-orphans", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `DELETE FROM hosting_plans
       WHERE (enhance_plan_id IS NULL OR is_active = false)
         AND NOT EXISTS (
           SELECT 1 FROM hosting_subscriptions
           WHERE plan_id = hosting_plans.id AND status = 'active'
         )
       RETURNING id, name`
    );
    res.json({ deleted: result.rows.length, plans: result.rows });
  } catch (error: any) {
    console.error("Failed to purge inactive plans:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to purge inactive plans" });
  }
});

/**
 * DELETE /api/admin/enhance/plans/:id
 * Hard-delete a single hosting plan. Blocked if active subscriptions reference it.
 */
router.delete("/plans/:id", async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const activeSubCheck = await query(
      `SELECT id FROM hosting_subscriptions WHERE plan_id = $1 AND status = 'active' LIMIT 1`,
      [id]
    );
    if (activeSubCheck.rows.length > 0) {
      return res.status(409).json({ error: "Cannot delete a plan that has active subscriptions" });
    }

    const result = await query(
      `DELETE FROM hosting_plans WHERE id = $1 RETURNING id, name`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Plan not found" });
    }

    res.json({ deleted: result.rows[0] });
  } catch (error: any) {
    console.error("Failed to delete plan:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete plan" });
  }
});

/**
 * GET /api/admin/enhance/subscriptions
 * List all hosting subscriptions across orgs
 */
router.get("/subscriptions", async (req: Request, res: Response) => {
  try {
    const { status, organization_id, attention } = req.query;
    const attentionOnly = ["1", "true", "yes"].includes(String(attention ?? "").toLowerCase())
      || String(status) === "attention";

    const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit), 10) || 10));
    const offset = (page - 1) * limit;

    let sql = `SELECT hs.*, org.name as organization_name, hp.name as plan_name,
                      hp.price_monthly,
                      latest_cycle.status as latest_billing_status,
                      latest_cycle.failure_reason as latest_billing_failure_reason,
                      latest_cycle.invoice_id as latest_invoice_id
               FROM hosting_subscriptions hs
               JOIN organizations org ON org.id = hs.organization_id
               LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
               LEFT JOIN LATERAL (
                 SELECT status, failure_reason, invoice_id
                 FROM hosting_billing_cycles hbc
                 WHERE hbc.hosting_subscription_id = hs.id
                 ORDER BY hbc.created_at DESC
                 LIMIT 1
               ) latest_cycle ON true
               WHERE 1=1`;
    const params: any[] = [];
    let paramIndex = 1;

    if (attentionOnly) {
      sql += ` AND (
        hs.status = 'error'
        OR (
          COALESCE(hs.settings->>'enhance_sync_missing', 'false') = 'true'
          AND hs.status <> 'cancelled'
        )
      )`;
    } else if (status && status !== "all" && status !== "attention") {
      sql += ` AND hs.status = $${paramIndex++}`;
      params.push(status);
    }
    if (organization_id) {
      sql += ` AND hs.organization_id = $${paramIndex++}`;
      params.push(organization_id);
    }

    const countSql = sql.replace(
      `SELECT hs.*, org.name as organization_name, hp.name as plan_name,
                      hp.price_monthly,
                      latest_cycle.status as latest_billing_status,
                      latest_cycle.failure_reason as latest_billing_failure_reason,
                      latest_cycle.invoice_id as latest_invoice_id`,
      "SELECT COUNT(*) as total"
    );
    const countResult = await query(countSql, params);
    const total = Number(countResult.rows[0]?.total ?? 0);
    const totalPages = Math.ceil(total / limit);

    sql += ` ORDER BY hs.created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    const result = await query(sql, params);
    res.json({
      subscriptions: result.rows.map((row: any) => presentAdminHostingSubscription(row)),
      pagination: { total, page, limit, offset, totalPages },
    });
  } catch (error) {
    console.error("Failed to get enhance subscriptions:", error);
    res.status(500).json({ error: "Failed to get subscriptions" });
  }
});

/**
 * GET /api/admin/enhance/subscriptions/health
 * Counts for canceled/error/missing Enhance subscriptions.
 */
router.get("/subscriptions/health", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'active')::int AS active,
         COUNT(*) FILTER (WHERE status = 'suspended')::int AS suspended,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
         COUNT(*) FILTER (WHERE status = 'error')::int AS error,
         COUNT(*) FILTER (WHERE status = 'provisioning')::int AS provisioning,
         COUNT(*) FILTER (
           WHERE COALESCE(settings->>'enhance_sync_missing', 'false') = 'true'
             AND status <> 'cancelled'
         )::int AS missing_on_enhance,
         COUNT(*) FILTER (
           WHERE status = 'error'
              OR (
                COALESCE(settings->>'enhance_sync_missing', 'false') = 'true'
                AND status <> 'cancelled'
              )
         )::int AS needs_attention
       FROM hosting_subscriptions`,
    );
    res.json(result.rows[0] ?? {
      active: 0,
      suspended: 0,
      cancelled: 0,
      error: 0,
      provisioning: 0,
      missing_on_enhance: 0,
      needs_attention: 0,
    });
  } catch (error: any) {
    console.error("Failed to get enhance subscription health:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get subscription health" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/retry-billing
 * Retry overdue hosting billing for one subscription.
 */
router.post("/subscriptions/:id/retry-billing", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;

  try {
    const result = await HostingBillingService.retrySubscriptionBilling(id, userId);
    if (!result.recovered) {
      return res.status(400).json({ success: false, error: result.error || "Billing retry failed" });
    }

    res.json({ success: true, invoiceId: result.invoiceId ?? null });

    notifySubscriptionOwnerOfAdminAction(
      id,
      "updated",
      "An administrator manually retried billing for your hosting subscription.",
    ).catch((err) =>
      console.error("Failed to send hosting admin action email (retry billing):", err),
    );
  } catch (error: any) {
    console.error("Failed to retry hosting billing:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to retry hosting billing" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/invoice
 * Ensure an invoice exists for the latest paid hosting billing cycle.
 */
router.post("/subscriptions/:id/invoice", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;

  try {
    const cycleResult = await query(
      `SELECT id, invoice_id
       FROM hosting_billing_cycles
       WHERE hosting_subscription_id = $1
         AND status IN ('paid', 'refunded')
       ORDER BY period_start DESC
       LIMIT 1`,
      [id]
    );
    if (cycleResult.rows.length === 0) {
      return res.status(404).json({ error: "No paid hosting billing cycle found" });
    }

    const invoiceId = cycleResult.rows[0].invoice_id
      || await HostingBillingService.ensureInvoiceForCycle(cycleResult.rows[0].id, userId);

    res.json({ success: true, invoiceId });
  } catch (error: any) {
    console.error("Failed to generate hosting invoice:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to generate hosting invoice" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/refund
 * Issue a wallet credit refund for a subscription (credits the main wallet).
 */
router.post("/subscriptions/:id/refund", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;
  const amount = Number(req.body?.amount);
  const reason = typeof req.body?.reason === "string" && req.body.reason.trim()
    ? req.body.reason.trim()
    : "Admin wallet credit refund";

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "amount must be a positive number" });
  }

  try {
    const sub = await getHostingSubscriptionById(id);
    if (!sub) {
      return res.status(404).json({ error: "Subscription not found" });
    }

    const cycleResult = await query(
      `SELECT id, payment_transaction_id
       FROM hosting_billing_cycles
       WHERE hosting_subscription_id = $1
         AND status IN ('paid', 'refunded')
       ORDER BY period_start DESC
       LIMIT 1`,
      [id]
    );
    const latestCycle = cycleResult.rows[0];

    const { refundId } = await RefundService.createRefund({
      organizationId: sub.organization_id,
      userId: sub.created_by,
      originalTransactionId: latestCycle?.payment_transaction_id || undefined,
      originalHostingSubscriptionId: id,
      originalHostingBillingCycleId: latestCycle?.id || undefined,
      amount,
      currency: "USD",
      reason,
      initiatedBy: userId,
      // Distinguished from a plain "admin" billing refund so the main
      // Refunds view (folded into BillingDashboard) can tell hosting
      // subscription refunds apart from ad-hoc wallet refunds.
      initiatedByType: "admin_hosting",
    });
    const processResult = await RefundService.processHostingWalletRefund(refundId);

    if (!processResult.success) {
      return res.status(400).json({ success: false, refundId, error: processResult.message });
    }

    res.status(201).json({ success: true, refundId });

    notifySubscriptionOwnerOfAdminAction(
      id,
      "updated",
      `An administrator issued a wallet credit refund of ${amount.toFixed(2)} USD. ${reason}`,
    ).catch((err) =>
      console.error("Failed to send hosting admin action email (refund):", err),
    );
  } catch (error: any) {
    console.error("Failed to create hosting refund:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create hosting refund" });
  }
});

/**
 * POST /api/admin/enhance/orgs/:orgId/sync-customer
 * Manually sync an organization to Enhance as a customer
 */
router.post("/orgs/:orgId/sync-customer", async (req: Request, res: Response) => {
  const { orgId } = req.params;
  const userId = (req as any).user?.id;

  try {
    const orgResult = await query(
      `SELECT id, name, enhance_customer_id FROM organizations WHERE id = $1`,
      [orgId]
    );
    if (orgResult.rows.length === 0) {
      return res.status(404).json({ error: "Organization not found" });
    }
    const org = orgResult.rows[0];

    if (org.enhance_customer_id) {
      return res.status(400).json({ error: "Organization already has an Enhance customer ID" });
    }

    const customer = await EnhanceService.createCustomer(config.ENHANCE_MASTER_ORG_ID, {
      name: org.name,
    });

    await query(
      `UPDATE organizations SET enhance_customer_id = $1 WHERE id = $2`,
      [customer.id, orgId]
    );

    await logActivity({
      userId,
      eventType: "enhance.customer.sync",
      entityType: "organization",
      entityId: orgId,
      message: `Synced organization to Enhance customer ${customer.id}`,
      status: "success",
      metadata: { enhance_customer_id: customer.id },
    });

    res.json({ success: true, enhance_customer_id: customer.id });
  } catch (error: any) {
    console.error("Failed to sync customer:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to sync customer" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/suspend
 * Admin suspend a subscription
 */
router.post("/subscriptions/:id/suspend", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;

  try {
    const sub = await getHostingSubscriptionById(id);
    if (!sub) {
      return res.status(404).json({ error: "Subscription not found" });
    }

    if (await HostingBillingService.hasUnpaidOverdueCycles(id)) {
      return res.status(409).json({
        error: "Subscription has unpaid overdue hosting billing. Retry billing before unsuspending.",
      });
    }

    if (sub.enhance_website_id) {
      await EnhanceService.updateWebsite(getEnhanceWebsiteOrgId(sub), sub.enhance_website_id, {
        status: "suspended",
      });
    }

    await query(`UPDATE hosting_subscriptions SET status = 'suspended' WHERE id = $1`, [id]);

    await logActivity({
      userId,
      organizationId: sub.organization_id,
      eventType: "hosting.admin.suspend",
      entityType: "hosting_subscription",
      entityId: id,
      message: `Admin suspended hosting subscription`,
      status: "success",
    });

    res.json({ success: true });

    notifySubscriptionOwnerOfAdminAction(id, "suspended").catch((err) =>
      console.error("Failed to send hosting admin action email (suspend):", err),
    );
  } catch (error: any) {
    console.error("Failed to suspend subscription:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to suspend subscription" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/unsuspend
 * Admin unsuspend a subscription
 */
router.post("/subscriptions/:id/unsuspend", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;

  try {
    const sub = await getHostingSubscriptionById(id);
    if (!sub) {
      return res.status(404).json({ error: "Subscription not found" });
    }

    if (sub.enhance_website_id) {
      await EnhanceService.updateWebsite(getEnhanceWebsiteOrgId(sub), sub.enhance_website_id, {
        status: "active",
      });
    }

    await query(`UPDATE hosting_subscriptions SET status = 'active' WHERE id = $1`, [id]);

    await logActivity({
      userId,
      organizationId: sub.organization_id,
      eventType: "hosting.admin.unsuspend",
      entityType: "hosting_subscription",
      entityId: id,
      message: `Admin unsuspended hosting subscription`,
      status: "success",
    });

    res.json({ success: true });

    notifySubscriptionOwnerOfAdminAction(id, "unsuspended").catch((err) =>
      console.error("Failed to send hosting admin action email (unsuspend):", err),
    );
  } catch (error: any) {
    console.error("Failed to unsuspend subscription:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to unsuspend subscription" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/sync-status
 * Refresh local status from Enhance. Does not debit or credit the wallet.
 */
router.post("/subscriptions/:id/sync-status", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;

  try {
    const sub = await getHostingSubscriptionById(id);
    if (!sub) {
      return res.status(404).json({ error: "Subscription not found" });
    }

    const enhanceOrgId = getEnhanceWebsiteOrgId(sub);
    const hadWebsiteId = Boolean(sub.enhance_website_id);
    const hadSubscriptionId = Boolean(sub.enhance_subscription_id);
    let website: { status?: string | null; isSuspended?: boolean | null; suspendedBy?: unknown } | null = null;
    let subscription: { status?: string | null } | null = null;
    let websiteMissing = false;
    let subscriptionMissing = false;
    let websiteError: string | null = null;
    let subscriptionError: string | null = null;

    if (hadWebsiteId) {
      try {
        website = await EnhanceService.getWebsite(enhanceOrgId, String(sub.enhance_website_id));
      } catch (error) {
        const described = describeEnhanceLookupError(error);
        websiteMissing = described.missing;
        if (!described.missing) websiteError = described.message;
      }
    }

    if (hadSubscriptionId) {
      try {
        subscription = await EnhanceService.getSubscription(
          enhanceOrgId,
          String(sub.enhance_subscription_id),
        );
      } catch (error) {
        const described = describeEnhanceLookupError(error);
        subscriptionMissing = described.missing;
        if (!described.missing) subscriptionError = described.message;
      }
    }

    const decision = decideHostingSyncUpdate({
      localStatus: String(sub.status ?? ""),
      hadWebsiteId,
      hadSubscriptionId,
      website,
      websiteMissing,
      subscription,
      subscriptionMissing,
      websiteError,
      subscriptionError,
    });

    const settingsPatch: Record<string, unknown> = {
      enhance_sync_at: new Date().toISOString(),
      enhance_sync_missing: decision.missingOnEnhance,
      enhance_website_status: decision.enhanceWebsiteStatus,
      enhance_subscription_status: decision.enhanceSubscriptionStatus,
      enhance_sync_error: decision.errorReason,
    };

    const nextStatus = decision.nextStatus;
    const params: unknown[] = [mergeHostingSettings(sub.settings, settingsPatch), id, sub.organization_id];
    let sql = `UPDATE hosting_subscriptions
               SET settings = $1::jsonb, updated_at = now()`;
    if (nextStatus === "cancelled") {
      sql += `, status = 'cancelled', cancelled_at = COALESCE(cancelled_at, now())`;
    } else if (nextStatus === "suspended") {
      sql += `, status = 'suspended'`;
    } else if (nextStatus === "active") {
      sql += `, status = 'active'`;
    }
    sql += ` WHERE id = $2 AND organization_id = $3 RETURNING *`;

    const updated = await query(sql, params);
    const row = updated.rows[0] ?? sub;

    await logActivity({
      userId,
      organizationId: sub.organization_id,
      eventType: "hosting.admin.sync_status",
      entityType: "hosting_subscription",
      entityId: id,
      message: nextStatus
        ? `Admin synced hosting subscription from Enhance (${sub.status} → ${nextStatus})`
        : `Admin synced hosting subscription from Enhance (status unchanged)`,
      status: decision.errorReason && !nextStatus ? "warning" : "success",
      metadata: {
        previous_status: sub.status,
        next_status: nextStatus ?? sub.status,
        missing_on_enhance: decision.missingOnEnhance,
        error_reason: decision.errorReason,
        enhance_website_status: decision.enhanceWebsiteStatus,
        enhance_subscription_status: decision.enhanceSubscriptionStatus,
      },
    });

    res.json({
      success: true,
      subscription: presentAdminHostingSubscription({
        ...row,
        organization_name: undefined,
      }),
      previous_status: sub.status,
      next_status: nextStatus ?? sub.status,
      missing_on_enhance: decision.missingOnEnhance,
      error_reason: decision.errorReason,
    });
  } catch (error: any) {
    console.error("Failed to sync hosting subscription from Enhance:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to sync subscription from Enhance" });
  }
});

/**
 * POST /api/admin/enhance/subscriptions/:id/mark-canceled
 * Mark the local row cancelled without deleting Enhance or touching the wallet.
 */
router.post("/subscriptions/:id/mark-canceled", async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = (req as any).user?.id;

  try {
    const sub = await getHostingSubscriptionById(id);
    if (!sub) {
      return res.status(404).json({ error: "Subscription not found" });
    }

    if (sub.status === "cancelled") {
      return res.json({
        success: true,
        already_cancelled: true,
        subscription: presentAdminHostingSubscription(sub),
      });
    }

    const settingsPatch = {
      admin_marked_canceled: true,
      admin_marked_canceled_at: new Date().toISOString(),
    };

    const updated = await query(
      `UPDATE hosting_subscriptions
       SET status = 'cancelled',
           cancelled_at = COALESCE(cancelled_at, now()),
           settings = $1::jsonb,
           updated_at = now()
       WHERE id = $2 AND organization_id = $3
       RETURNING *`,
      [mergeHostingSettings(sub.settings, settingsPatch), id, sub.organization_id],
    );

    await logActivity({
      userId,
      organizationId: sub.organization_id,
      eventType: "hosting.admin.mark_canceled",
      entityType: "hosting_subscription",
      entityId: id,
      message: `Admin marked hosting subscription as canceled`,
      status: "success",
      metadata: {
        previous_status: sub.status,
        domain: sub.domain ?? null,
      },
    });

    res.json({
      success: true,
      subscription: presentAdminHostingSubscription(updated.rows[0] ?? sub),
    });
  } catch (error: any) {
    console.error("Failed to mark hosting subscription canceled:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to mark subscription as canceled" });
  }
});

export default router;
