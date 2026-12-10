import express, { type Request, type Response } from "express";
import { authenticateToken } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { resolveHostingContext, unwrapItems, successPayload } from "../../lib/hostingRouteHelpers.js";
import { validatePersistentAppBody } from "../../lib/persistentApps.js";
import { EnhanceService } from "../../services/enhanceService.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

// Persistent Apps (Runtime / Background processes)
router.get("/:id/persistent-apps", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const apps = await EnhanceService.getWebsitePersistentApps(context.websiteId);
    const items = unwrapItems(apps);
    res.json({ items, apps: items });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get persistent apps" });
  }
});

router.post("/:id/persistent-apps", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  let body: Record<string, any>;
  try {
    body = validatePersistentAppBody(req.body);
  } catch (validationError: any) {
    return res.status(400).json({ error: validationError.message });
  }
  try {
    const result = await EnhanceService.createWebsitePersistentApp(context.websiteId, body);
    res.json(successPayload(result));
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create persistent app" });
  }
});

router.patch("/:id/persistent-apps/:appId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  let body: Record<string, any>;
  try {
    body = validatePersistentAppBody(req.body, { partial: true });
  } catch (validationError: any) {
    return res.status(400).json({ error: validationError.message });
  }
  try {
    const result = await EnhanceService.updateWebsitePersistentApp(context.websiteId, req.params.appId, body);
    res.json(successPayload(result));
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update persistent app" });
  }
});

router.delete("/:id/persistent-apps/:appId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    await EnhanceService.deleteWebsitePersistentApp(context.websiteId, req.params.appId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete persistent app" });
  }
});

router.get("/:id/persistent-apps/:appId/log", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const result = await EnhanceService.getWebsitePersistentAppLog(context.websiteId, req.params.appId);
    res.json(result);
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get persistent app log" });
  }
});

router.post("/:id/nvm", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const result = await EnhanceService.installWebsiteNvm(context.websiteId);
    res.json(successPayload(result));
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to install Node.js runtime" });
  }
});

router.get("/:id/node/possible-versions", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const versions = await EnhanceService.getPossibleNodeVersions(context.websiteId);
    res.json({ versions: unwrapItems<string>(versions) });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get possible Node.js versions" });
  }
});

router.get("/:id/node/versions", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const versions = await EnhanceService.getInstalledNodeVersions(context.websiteId);
    res.json({ versions: unwrapItems<string>(versions) });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get installed Node.js versions" });
  }
});

router.post("/:id/node/versions", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const version = String(req.body?.version ?? req.body ?? "").trim();
    if (!version) return res.status(400).json({ error: "Version is required" });
    const result = await EnhanceService.installNodeVersion(context.websiteId, version);
    res.json(successPayload(result));
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to install Node.js version" });
  }
});

router.put("/:id/node/versions/default", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const context = await resolveHostingContext(req, res);
  if (!context) return;
  try {
    const version = String(req.body?.version ?? req.body ?? "").trim();
    if (!version) return res.status(400).json({ error: "Version is required" });
    const result = await EnhanceService.setDefaultNodeVersion(context.websiteId, version);
    res.json(successPayload(result));
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to set default Node.js version" });
  }
});

export default router;
