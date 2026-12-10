import express, { type Request, type Response } from "express";
import { authenticateToken } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionForOrganization } from "../../lib/hostingEnhanceOrg.js";
import {
  appKindFromPayload,
  getHostingPlanFeaturesForPlanId,
  planAllowsApp,
} from "../../lib/hostingPlanAllowedApps.js";
import { booleanQuery } from "../../lib/hostingRouteHelpers.js";
import { unwrapItems } from "../../lib/unwrapItems.js";
import { EnhanceService } from "../../services/enhanceService.js";
import { ValidationPatterns } from "../../lib/validation.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

async function resolveSubscription(req: Request, res: Response) {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;
  if (!ValidationPatterns.uuid.test(id)) {
    res.status(404).json({ error: "Service not found" });
    return null;
  }
  const subscription = await getHostingSubscriptionForOrganization(id, organizationId);
  if (!subscription) {
    res.status(404).json({ error: "Service not found" });
    return null;
  }
  return subscription;
}

function requireWebsiteId(subscription: any, res: Response): string | null {
  if (!subscription.enhance_website_id) {
    res.status(400).json({ error: "Website not yet provisioned" });
    return null;
  }

  return String(subscription.enhance_website_id);
}

function requireEnhanceSubscriptionId(subscription: any, res: Response): string | null {
  if (!subscription.enhance_subscription_id) {
    res.status(400).json({ error: "Enhance subscription not yet provisioned" });
    return null;
  }

  return String(subscription.enhance_subscription_id);
}

function isWordpressApp(app: any): boolean {
  return String(app?.app ?? app?.kind ?? "").toLowerCase() === "wordpress";
}

function shouldRefreshAppVersion(app: any): boolean {
  const version = String(app?.version ?? "").trim();
  return !version || version === "0.0.0" || version.toLowerCase() === "unknown";
}

function readVersionValue(result: any): string | null {
  if (typeof result === "string" && result.trim()) return result.trim();
  if (typeof result?.version === "string" && result.version.trim()) return result.version.trim();
  return null;
}

async function enrichInstalledAppsWithRuntimeVersions(orgId: string, websiteId: string, apps: any[]) {
  return Promise.all(
    apps.map(async (app) => {
      const appId = String(app?.id ?? app?.appId ?? app?.app_id ?? "");
      if (!appId || !isWordpressApp(app) || !shouldRefreshAppVersion(app)) {
        return app;
      }

      try {
        const versionResult = await EnhanceService.getWordpressAppVersion(orgId, websiteId, appId);
        const version = readVersionValue(versionResult);
        return version ? { ...app, version } : app;
      } catch (error) {
        console.warn("Failed to enrich WordPress app version:", error);
        return app;
      }
    }),
  );
}

// Installable apps for this subscription
router.get("/:id/installable", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const enhanceSubscriptionId = requireEnhanceSubscriptionId(sub, res);
  if (!enhanceSubscriptionId) return;
  try {
    const planFeatures = await getHostingPlanFeaturesForPlanId(sub.plan_id);
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getInstallableApps(enhanceWebsiteOrgId, enhanceSubscriptionId);
    const apps = unwrapItems(result) as any[];

    // Inject a synthetic OpenClaw entry when Enhance's catalog omits it. OpenClaw
    // is a valid WebsiteAppKind (OAS) but the subscription catalog endpoint doesn't
    // always advertise it. Only synthesize when the plan's allowedApps permits it.
    // Skip the inject when OpenClaw is already installed on this website.
    const openclawAllowed = planAllowsApp(planFeatures, "openclaw");
    const hasOpenclawInCatalog = apps.some((a) => String(a?.app ?? "").toLowerCase() === "openclaw");
    if (openclawAllowed && !hasOpenclawInCatalog && sub.enhance_website_id) {
      const websiteId = requireWebsiteId(sub, res);
      if (websiteId) {
        let openclawAlreadyInstalled = false;
        try {
          const installed = await EnhanceService.getWebsiteApps(enhanceWebsiteOrgId, websiteId);
          const installedList = unwrapItems(installed) as any[];
          openclawAlreadyInstalled = installedList.some((a) =>
            String(a?.app ?? a?.kind ?? "").toLowerCase() === "openclaw",
          );
        } catch {
          // If the installed-apps check fails, still surface openclaw as
          // installable — a duplicate install attempt is harmless and will be
          // rejected upstream by Enhance.
        }
        if (!openclawAlreadyInstalled) {
          apps.push({
            app: "openclaw",
            version: "0.0.0",
            isLatest: true,
            description: "OpenClaw AI gateway — install and manage your AI agents.",
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    const filtered = apps.filter((a) => planAllowsApp(planFeatures, String(a?.app ?? a?.kind ?? "")));
    res.json({ apps: filtered });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get installable apps" });
  }
});

// Installed apps on this website
router.get("/:id/apps", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getWebsiteApps(enhanceWebsiteOrgId, websiteId);
    const apps = await enrichInstalledAppsWithRuntimeVersions(enhanceWebsiteOrgId, websiteId, unwrapItems(result));
    res.json({ apps });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get installed apps" });
  }
});

// Install a new app
router.post("/:id/apps", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const planFeatures = await getHostingPlanFeaturesForPlanId(sub.plan_id);
    const appKind = appKindFromPayload(req.body);
    if (!appKind) {
      res.status(400).json({ error: "App kind is required" });
      return;
    }
    if (!planAllowsApp(planFeatures, appKind)) {
      res.status(403).json({ error: "This app is not allowed on your hosting plan", code: "app_not_allowed" });
      return;
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.createWebsiteApp(enhanceWebsiteOrgId, websiteId, req.body);
    res.json(result);
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to install app" });
  }
});

// Delete an installed app
router.delete("/:id/apps/:appId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteWebsiteApp(enhanceWebsiteOrgId, websiteId, req.params.appId, {
      backupBeforeOperation: booleanQuery(req.query.backupBeforeOperation),
    });
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete app" });
  }
});

export default router;
