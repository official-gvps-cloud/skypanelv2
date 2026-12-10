import express, { type Request, type Response } from "express";
import { authenticateToken } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionForOrganization } from "../../lib/hostingEnhanceOrg.js";
import { booleanQuery } from "../../lib/hostingRouteHelpers.js";
import { hasCompletedFirstBackup, normalizeHostingBackup } from "../../lib/hostingBackups.js";
import { unwrapItems } from "../../lib/unwrapItems.js";
import { EnhanceApiError, EnhanceService } from "../../services/enhanceService.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

/**
 * Extract a user-friendly message from an Enhance API error body.
 * Mirrors the helper used in ftp.ts / mysql.ts / postgresql.ts / email.ts.
 */
function getEnhanceErrorMessage(error: EnhanceApiError, fallbackMessage: string): string {
  const body = error.responseBody;
  if (typeof body === "string" && body.trim()) return body;
  if (body && typeof body === "object") {
    const responseBody = body as Record<string, any>;
    const message = responseBody.detail ?? responseBody.message ?? responseBody.reason ?? responseBody.error;
    if (typeof message === "string" && message.trim()) return message;
    if (Array.isArray(responseBody.errors) && responseBody.errors.length > 0) {
      const firstError = responseBody.errors[0];
      if (typeof firstError === "string") return firstError;
      if (firstError && typeof firstError === "object") {
        const nestedMessage = firstError.reason ?? firstError.message ?? firstError.error;
        if (typeof nestedMessage === "string" && nestedMessage.trim()) return nestedMessage;
      }
    }
  }
  return error.message || fallbackMessage;
}

/**
 * Send an error response that surfaces the real Enhance upstream status code
 * and message for EnhanceApiError, falling back to a generic 500 for anything
 * unexpected. This lets the frontend distinguish "SSH not yet provisioned"
 * (4xx) from genuine server failures.
 */
function sendSshError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof EnhanceApiError) {
    res.status(error.statusCode ?? 500).json({ error: getEnhanceErrorMessage(error, fallbackMessage) });
    return;
  }
  sendSafeErrorResponse(res, error, 500, { fallbackMessage });
}

async function resolveSubscription(req: Request, res: Response) {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;
  const subscription = await getHostingSubscriptionForOrganization(id, organizationId);
  if (!subscription) {
    res.status(404).json({ error: "Service not found" });
    return null;
  }
  if (!subscription.enhance_website_id) {
    res.status(400).json({ error: "Website not yet provisioned" });
    return null;
  }
  return subscription;
}

/**
 * Enhance's website SSH API 500s until the first restorable backup exists.
 * Refuse SSH mutations/reads until then so that 500 never reaches the client.
 * Backup-list failures stay a generic 500 — we cannot prove a restore point.
 */
async function requireFirstBackup(sub: any, res: Response): Promise<boolean> {
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getWebsiteBackups(enhanceWebsiteOrgId, sub.enhance_website_id);
    const backups = unwrapItems(result).map(normalizeHostingBackup);
    if (!hasCompletedFirstBackup(backups)) {
      res.status(409).json({
        error: "SSH access is available after the first backup completes.",
        code: "ssh_awaiting_first_backup",
      });
      return false;
    }
    return true;
  } catch (error: unknown) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get backups" });
    return false;
  }
}

router.get("/:id/ssh-keys", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  if (!(await requireFirstBackup(sub, res))) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getWebsiteSshKeys(enhanceWebsiteOrgId, sub.enhance_website_id, {
      sanitize: booleanQuery(req.query.sanitize),
    });
    res.json({ keys: unwrapItems(result) });
  } catch (error: any) {
    sendSshError(res, error, "Failed to get SSH keys");
  }
});

router.post("/:id/ssh-keys", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  if (!(await requireFirstBackup(sub, res))) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.createWebsiteSshKey(enhanceWebsiteOrgId, sub.enhance_website_id, req.body);
    res.json(result);
  } catch (error: any) {
    sendSshError(res, error, "Failed to create SSH key");
  }
});

router.patch("/:id/ssh-keys/:keyId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  if (!(await requireFirstBackup(sub, res))) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.updateWebsiteSshKey(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.keyId, req.body);
    res.json(result ?? { success: true });
  } catch (error: any) {
    sendSshError(res, error, "Failed to update SSH key");
  }
});

router.delete("/:id/ssh-keys/:keyId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  if (!(await requireFirstBackup(sub, res))) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteWebsiteSshKey(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.keyId);
    res.json({ success: true });
  } catch (error: any) {
    sendSshError(res, error, "Failed to delete SSH key");
  }
});

router.post("/:id/ssh-password", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  if (!(await requireFirstBackup(sub, res))) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const newPassword = String(req.body?.newPassword ?? req.body?.password ?? "").trim();
    if (!newPassword) return res.status(400).json({ error: "New SSH password is required" });
    const result = await EnhanceService.authorizeWebsiteSshPassword(enhanceWebsiteOrgId, sub.enhance_website_id, newPassword);
    res.status(201).json(result ?? { success: true });
  } catch (error: any) {
    sendSshError(res, error, "Failed to set SSH password");
  }
});

export default router;
