import express, { type Request, type Response } from "express";
import { authenticateToken, requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionForOrganization } from "../../lib/hostingEnhanceOrg.js";
import { EnhanceApiError, EnhanceService } from "../../services/enhanceService.js";
import { checkDatabaseQuota } from "../../lib/hostingDatabaseQuota.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { unwrapItems } from "../../lib/unwrapItems.js";
import { normalizePostgresUser, normalizeSqlDatabase, validateDatabaseName } from "./databaseNormalizers.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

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

function getEnhanceErrorMessage(error: EnhanceApiError, fallbackMessage: string): string {
  const body = error.responseBody;
  if (typeof body === "string" && body.trim()) return body;

  if (body && typeof body === "object") {
    const responseBody = body as Record<string, any>;
    if (Array.isArray(responseBody.errors) && responseBody.errors.length > 0) {
      const firstError = responseBody.errors[0];
      if (typeof firstError === "string") return firstError;
      if (firstError && typeof firstError === "object") {
        const nestedMessage = firstError.reason ?? firstError.message ?? firstError.error;
        if (typeof nestedMessage === "string" && nestedMessage.trim()) return nestedMessage;
      }
    }

    const message = responseBody.detail ?? responseBody.message ?? responseBody.reason ?? responseBody.error;
    if (typeof message === "string" && message.trim()) return message;
    if (message && typeof message === "object" && typeof message.message === "string") return message.message;
  }

  return error.message || fallbackMessage;
}

function sendPostgresError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof EnhanceApiError) {
    res.status(error.statusCode ?? 500).json({ error: getEnhanceErrorMessage(error, fallbackMessage) });
    return;
  }

  sendSafeErrorResponse(res, error, 500, { fallbackMessage });
}

// PostgreSQL Databases
router.get("/:id/postgresql-dbs", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const dbs = await EnhanceService.getWebsitePostgresqlDbs(enhanceWebsiteOrgId, sub.enhance_website_id);
    res.json({ databases: unwrapItems(dbs).map(normalizeSqlDatabase) });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to get PostgreSQL databases");
  }
});

router.post("/:id/postgresql-dbs", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const { name } = req.body ?? {};
    if (typeof name !== "string") {
      res.status(400).json({ error: "Database name is required" });
      return;
    }
    const validationError = validateDatabaseName(name);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    const { exceeded, quota } = await checkDatabaseQuota(sub, "postgresqlDbs");
    if (exceeded) {
      res.status(409).json({
        error: `Your plan allows ${quota.total} PostgreSQL database(s). Delete one before creating a new database, or upgrade your plan.`,
        code: "database_quota_exceeded",
        limit: quota.total,
        usage: quota.usage,
      });
      return;
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.createWebsitePostgresqlDb(enhanceWebsiteOrgId, sub.enhance_website_id, { name: name.trim() });
    res.status(201).json({ success: true, result });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to create PostgreSQL database");
  }
});

router.delete("/:id/postgresql-dbs/:dbName", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteWebsitePostgresqlDb(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.dbName);
    res.json({ success: true });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to delete PostgreSQL database");
  }
});

// PostgreSQL Users
router.get("/:id/postgresql-users", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const users = await EnhanceService.getWebsitePostgresqlUsers(enhanceWebsiteOrgId, sub.enhance_website_id);
    res.json({ users: unwrapItems(users).map(normalizePostgresUser) });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to get PostgreSQL users");
  }
});

router.post("/:id/postgresql-users", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const { username, password } = req.body ?? {};
    if (typeof username !== "string" || !username.trim() || typeof password !== "string" || !password) {
      res.status(400).json({ error: "username and password are required" });
      return;
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.createWebsitePostgresqlUser(enhanceWebsiteOrgId, sub.enhance_website_id, {
      username: username.trim(),
      password,
    });
    res.status(201).json({ success: true, result });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to create PostgreSQL user");
  }
});

router.patch("/:id/postgresql-users/:username", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const { password } = req.body ?? {};
    if (typeof password !== "string" || !password) {
      res.status(400).json({ error: "password is required" });
      return;
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.updateWebsitePostgresqlUser(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.username, { password });
    res.json({ success: true });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to update PostgreSQL user");
  }
});

router.delete("/:id/postgresql-users/:username", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteWebsitePostgresqlUser(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.username);
    res.json({ success: true });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to delete PostgreSQL user");
  }
});

// PostgreSQL privileges — full super-admin grant per DB
router.post("/:id/postgresql-users/:username/privileges", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const { dbName } = req.body ?? {};
    if (typeof dbName !== "string" || !dbName.trim()) {
      res.status(400).json({ error: "dbName is required" });
      return;
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.grantWebsitePostgresqlUserPrivileges(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.username, dbName.trim());
    res.status(201).json({ success: true });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to grant PostgreSQL privileges");
  }
});

router.delete("/:id/postgresql-users/:username/privileges/:dbName", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.revokeWebsitePostgresqlUserPrivileges(enhanceWebsiteOrgId, sub.enhance_website_id, req.params.username, req.params.dbName);
    res.json({ success: true });
  } catch (error: any) {
    sendPostgresError(res, error, "Failed to revoke PostgreSQL privileges");
  }
});

export default router;
