/**
 * Admin Enhance Server / Node Fleet Admin Routes
 *
 * Zero admin UI touched Enhance's server-fleet API before this file — every
 * route here is net-new surface area over the existing EnhanceService client
 * (api/services/enhanceService.ts). Also covers the platform-wide login
 * policy / admin-lockdown / prohibited-domains / orchd-log settings and the
 * blocked-IP / blocked-login security reports, since those live on the same
 * Enhance "platform" surface (not per-website/per-subscription) as the server
 * fleet and are otherwise completely unused today.
 *
 * Mount (reported to coordinator, not wired here — see AGENTS.md hard
 * constraint on api/routes/admin/index.ts):
 *   import enhanceServersAdminRouter from "./enhanceServers.js";
 *   router.use("/enhance", enhanceServersAdminRouter);
 *
 * Resulting paths: /api/admin/enhance/servers/**, /api/admin/enhance/login-policy/**,
 * /api/admin/enhance/reports/** (sibling to the existing /api/admin/enhance/plans,
 * /api/admin/enhance/subscriptions mounted from enhance.ts at the same prefix).
 */
import express, { type Request, type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { EnhanceApiError, EnhanceService } from "../../services/enhanceService.js";
import { logActivity } from "../../services/activityLogger.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

/**
 * Runs `work`, JSON-serializes the result (or `{ success: true }` for void
 * results), and on failure preserves the upstream Enhance status code
 * (EnhanceApiError) instead of collapsing everything to a generic 500 — this
 * file has ~35 routes and repeating a full try/catch per route would dwarf
 * the actual logic, so this is the one shared seam.
 */
async function handleEnhance<T>(
  res: Response,
  work: () => Promise<T>,
  fallbackMessage: string,
): Promise<void> {
  try {
    const result = await work();
    res.json(result === undefined ? { success: true } : result);
  } catch (error: any) {
    const status = error instanceof EnhanceApiError && error.statusCode ? error.statusCode : 500;
    console.error(`${fallbackMessage}:`, error);
    sendSafeErrorResponse(res, error, status, { fallbackMessage });
  }
}

function logFleetAction(
  req: AuthenticatedRequest,
  eventType: string,
  entityId: string,
  message: string,
  metadata: Record<string, unknown> = {},
) {
  return logActivity(
    {
      userId: req.user?.id,
      organizationId: null,
      eventType,
      entityType: "enhance_server",
      entityId,
      message,
      status: "success",
      metadata,
    },
    req,
  );
}

function logPolicyAction(
  req: AuthenticatedRequest,
  eventType: string,
  message: string,
  metadata: Record<string, unknown> = {},
) {
  return logActivity(
    {
      userId: req.user?.id,
      organizationId: null,
      eventType,
      entityType: "enhance_login_policy",
      entityId: "global",
      message,
      status: "success",
      metadata,
    },
    req,
  );
}

// ============================================================
// Server / Node Fleet
// ============================================================
// Specific sub-paths are declared before the "/servers/:id" catch-all so
// Express doesn't swallow them as an :id param.

router.get("/servers/registration-key", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getRegistrationKey(), "Failed to get registration key");
});

router.get("/servers/install-cmd", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getInstallCmd(), "Failed to get install command");
});

router.get("/servers/groups", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getServerGroups(), "Failed to list server groups");
});

router.get("/servers/dns-pool", async (_req: Request, res: Response) => {
  await handleEnhance(
    res,
    () => EnhanceService.getDnsPool(),
    "Failed to get DNS pool",
  );
});

router.get("/servers", async (req: Request, res: Response) => {
  const { offset, limit, sortBy, sortOrder } = req.query;
  await handleEnhance(
    res,
    () =>
      EnhanceService.getServers({
        offset: offset ? Number(offset) : undefined,
        limit: limit ? Number(limit) : undefined,
        sortBy: typeof sortBy === "string" ? sortBy : undefined,
        sortOrder: typeof sortOrder === "string" ? sortOrder : undefined,
      }),
    "Failed to list servers",
  );
});

router.get("/servers/:id", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getServer(req.params.id), "Failed to get server");
});

router.patch("/servers/:id", async (req: AuthenticatedRequest, res: Response) => {
  const { friendlyName, group } = req.body || {};
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.configureServer(req.params.id, { friendlyName, group });
      await logFleetAction(req, "enhance_server.configure", req.params.id, "Updated server name/group", {
        friendlyName,
        group,
      });
    },
    "Failed to configure server",
  );
});

router.delete("/servers/:id", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.deleteServer(req.params.id);
      await logFleetAction(req, "enhance_server.delete", req.params.id, "Removed server from cluster");
    },
    "Failed to remove server",
  );
});

router.post("/servers/:id/decommission", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setServerDecommissioned(req.params.id);
      await logFleetAction(req, "enhance_server.decommission", req.params.id, "Marked server decommissioned");
    },
    "Failed to decommission server",
  );
});

router.get("/servers/:id/status", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getServerStatus(req.params.id), "Failed to get server status");
});

router.post("/servers/:id/status", async (req: AuthenticatedRequest, res: Response) => {
  const action = req.body?.action;
  if (action !== "gracefulReboot" && action !== "forceReboot") {
    return res.status(400).json({ error: "action must be 'gracefulReboot' or 'forceReboot'" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setServerStatus(req.params.id, action);
      await logFleetAction(req, "enhance_server.reboot", req.params.id, `Requested ${action} on server`, { action });
    },
    "Failed to set server status",
  );
});

// ---- Roles ----

router.get("/servers/:id/roles", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getServerRoles(req.params.id), "Failed to get server roles");
});

router.get("/servers/:id/roles/:role", async (req: Request, res: Response) => {
  await handleEnhance(
    res,
    () => EnhanceService.getServerRole(req.params.id, req.params.role),
    "Failed to get server role",
  );
});

router.put("/servers/:id/roles/:role", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.installServerRole(req.params.id, req.params.role, req.body);
      await logFleetAction(req, "enhance_server.role.install", req.params.id, `Installed role '${req.params.role}'`, {
        role: req.params.role,
      });
    },
    "Failed to install server role",
  );
});

router.patch("/servers/:id/roles/:role", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.updateServerRole(req.params.id, req.params.role, req.body);
      await logFleetAction(req, "enhance_server.role.update", req.params.id, `Updated role '${req.params.role}'`, {
        role: req.params.role,
        data: req.body,
      });
    },
    "Failed to update server role",
  );
});

router.delete("/servers/:id/roles/:role", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.uninstallServerRole(req.params.id, req.params.role);
      await logFleetAction(req, "enhance_server.role.uninstall", req.params.id, `Uninstalled role '${req.params.role}'`, {
        role: req.params.role,
      });
    },
    "Failed to uninstall server role",
  );
});

// ---- Web server kind ----

router.get("/servers/:id/webserver", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getWebserverKind(req.params.id), "Failed to get web server kind");
});

router.put("/servers/:id/webserver", async (req: AuthenticatedRequest, res: Response) => {
  const webserverKind = req.body?.webserverKind;
  if (typeof webserverKind !== "string") {
    return res.status(400).json({ error: "webserverKind is required" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setWebserverKind(req.params.id, webserverKind);
      await logFleetAction(req, "enhance_server.webserver.set", req.params.id, `Set web server kind to ${webserverKind}`, {
        webserverKind,
      });
    },
    "Failed to set web server kind",
  );
});

// ---- ModSecurity / OWASP ----

router.get("/servers/:id/modsec-status", async (req: Request, res: Response) => {
  await handleEnhance(
    res,
    () => EnhanceService.getServerModSecurityStatus(req.params.id),
    "Failed to get ModSecurity status",
  );
});

router.put("/servers/:id/modsec-status", async (req: AuthenticatedRequest, res: Response) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    return res.status(400).json({ error: "enabled must be a boolean" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setServerModSecurityStatus(req.params.id, enabled);
      await logFleetAction(
        req,
        "enhance_server.modsec.toggle",
        req.params.id,
        `${enabled ? "Enabled" : "Disabled"} ModSecurity`,
        { enabled },
      );
    },
    "Failed to set ModSecurity status",
  );
});

router.get("/servers/:id/owasp", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOwaspRulesVersion(req.params.id), "Failed to get OWASP rules version");
});

router.post("/servers/:id/owasp", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.updateOwaspRules(req.params.id);
      await logFleetAction(req, "enhance_server.owasp.update", req.params.id, "Updated OWASP rules to latest version");
    },
    "Failed to update OWASP rules",
  );
});

router.get("/servers/:id/modsec-conf", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getServerModSecurityConfig(req.params.id), "Failed to get ModSecurity config");
});

router.put("/servers/:id/modsec-conf", async (req: AuthenticatedRequest, res: Response) => {
  const conf = req.body?.conf;
  if (typeof conf !== "string") {
    return res.status(400).json({ error: "conf must be a string" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setServerModSecurityConfig(req.params.id, conf);
      await logFleetAction(req, "enhance_server.modsec.conf.set", req.params.id, "Updated ModSecurity custom config");
    },
    "Failed to set ModSecurity config",
  );
});

router.delete("/servers/:id/modsec-conf", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.resetServerModSecurityConfig(req.params.id);
      await logFleetAction(req, "enhance_server.modsec.conf.reset", req.params.id, "Reset ModSecurity config to default");
    },
    "Failed to reset ModSecurity config",
  );
});

// ---- Spam / SMTP ----

router.get("/servers/:id/spam/ip-whitelist", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getSpamIpWhitelist(req.params.id), "Failed to get spam IP whitelist");
});

router.post("/servers/:id/spam/ip-whitelist", async (req: AuthenticatedRequest, res: Response) => {
  const ip = req.body?.ip;
  if (typeof ip !== "string" || !ip.trim()) {
    return res.status(400).json({ error: "ip is required" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.addSpamIpWhitelist(req.params.id, ip.trim());
      await logFleetAction(req, "enhance_server.spam_whitelist.add", req.params.id, `Added ${ip} to spam IP whitelist`, { ip });
    },
    "Failed to add to spam IP whitelist",
  );
});

router.delete("/servers/:id/spam/ip-whitelist", async (req: AuthenticatedRequest, res: Response) => {
  const ip = req.body?.ip;
  if (typeof ip !== "string" || !ip.trim()) {
    return res.status(400).json({ error: "ip is required" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.deleteSpamIpWhitelist(req.params.id, ip.trim());
      await logFleetAction(req, "enhance_server.spam_whitelist.remove", req.params.id, `Removed ${ip} from spam IP whitelist`, { ip });
    },
    "Failed to remove from spam IP whitelist",
  );
});

router.get("/servers/:id/spam/smtp-rate-limit", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getSmtpRateLimitHourly(req.params.id), "Failed to get SMTP rate limit");
});

router.put("/servers/:id/spam/smtp-rate-limit", async (req: AuthenticatedRequest, res: Response) => {
  const value = Number(req.body?.value);
  if (!Number.isFinite(value) || value < 0) {
    return res.status(400).json({ error: "value must be a non-negative number" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setSmtpRateLimitHourly(req.params.id, value);
      await logFleetAction(req, "enhance_server.smtp_rate_limit.set", req.params.id, `Set hourly SMTP rate limit to ${value}`, { value });
    },
    "Failed to set SMTP rate limit",
  );
});

router.get("/servers/:id/spam/website-rate-limit", async (req: Request, res: Response) => {
  await handleEnhance(
    res,
    () => EnhanceService.getWebsiteGeneratedRateLimitHourly(req.params.id),
    "Failed to get website-generated email rate limit",
  );
});

router.put("/servers/:id/spam/website-rate-limit", async (req: AuthenticatedRequest, res: Response) => {
  const raw = req.body?.value;
  const value = raw === null ? null : Number(raw);
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    return res.status(400).json({ error: "value must be a non-negative number or null" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setWebsiteGeneratedRateLimitHourly(req.params.id, value);
      await logFleetAction(
        req,
        "enhance_server.website_rate_limit.set",
        req.params.id,
        `Set hourly website-generated email rate limit to ${value ?? "unlimited"}`,
        { value },
      );
    },
    "Failed to set website-generated email rate limit",
  );
});

// ---- Packages ----

router.get("/servers/:id/packages", async (req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getSystemPackageUpdateInfo(req.params.id), "Failed to get package update info");
});

router.put("/servers/:id/packages", async (req: AuthenticatedRequest, res: Response) => {
  const name = req.body?.name;
  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "name is required" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.updateSystemPackage(req.params.id, name);
      await logFleetAction(req, "enhance_server.package.update", req.params.id, `Updated system package '${name}'`, { name });
    },
    "Failed to update system package",
  );
});

// ---- Stats (read-only) ----

/** Coerce Enhance numeric fields that may arrive as strings or snake_case. */
function normalizeServerStatEntry(raw: any) {
  const num = (v: unknown) => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };
  return {
    serverId: raw?.serverId ?? raw?.server_id ?? "",
    ioWait: num(raw?.ioWait ?? raw?.io_wait),
    ramUsage: num(raw?.ramUsage ?? raw?.ram_usage),
    swapUsage: num(raw?.swapUsage ?? raw?.swap_usage),
    systemLoad: num(raw?.systemLoad ?? raw?.system_load),
    uptime: num(raw?.uptime),
    recordedAt: raw?.recordedAt ?? raw?.recorded_at ?? "",
  };
}

/**
 * OAS leaves ramUsage/swapUsage units undocumented. The admin UI expects %.
 * If the series max is in (0, 1.5], treat values as 0–1 fractions and scale ×100.
 */
function scaleMemoryPercents<T extends { ramUsage: number; swapUsage: number }>(items: T[]): T[] {
  let maxMem = 0;
  for (const item of items) {
    for (const v of [item.ramUsage, item.swapUsage]) {
      if (Number.isFinite(v) && v > maxMem) maxMem = v;
    }
  }
  if (!(maxMem > 0 && maxMem <= 1.5)) return items;
  return items.map((item) => ({
    ...item,
    ramUsage: Number.isFinite(item.ramUsage) ? item.ramUsage * 100 : item.ramUsage,
    swapUsage: Number.isFinite(item.swapUsage) ? item.swapUsage * 100 : item.swapUsage,
  }));
}

/**
 * ServerIowait OAS is inconsistent (required `load`, property `ioWait`).
 * Enhance may return a bare number, snake_case, or `{ load }`.
 */
function normalizeIowaitResponse(raw: unknown): { ioWait: number } | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return { ioWait: raw };
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw);
    return Number.isFinite(n) ? { ioWait: n } : null;
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const n = Number(o.ioWait ?? o.io_wait ?? o.load);
  return Number.isFinite(n) ? { ioWait: n } : null;
}

router.get("/servers/:id/historic-stats", async (req: Request, res: Response) => {
  const { start, end } = req.query;
  await handleEnhance(
    res,
    async () => {
      const listing = await EnhanceService.getServerHistoricStats(req.params.id, {
        start: typeof start === "string" ? start : undefined,
        end: typeof end === "string" ? end : undefined,
      });
      const rawItems = Array.isArray(listing?.items) ? listing.items : [];
      const items = scaleMemoryPercents(rawItems.map(normalizeServerStatEntry));
      return { items };
    },
    "Failed to get server historic stats",
  );
});

router.get("/servers/:id/live-stats", async (req: Request, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      const [uptime, load, iowaitRaw, disk, memory, network] = await Promise.all([
        EnhanceService.getServerUptime(req.params.id).catch(() => null),
        EnhanceService.getServerLoad(req.params.id).catch(() => null),
        EnhanceService.getServerIowait(req.params.id).catch(() => null),
        EnhanceService.getServerDiskUsage(req.params.id).catch(() => null),
        EnhanceService.getServerMemoryUsage(req.params.id).catch(() => null),
        EnhanceService.getServerNetworkStats(req.params.id).catch(() => null),
      ]);
      return {
        uptime,
        load,
        iowait: normalizeIowaitResponse(iowaitRaw),
        disk,
        memory,
        network,
      };
    },
    "Failed to get server live stats",
  );
});

// ============================================================
// Login Policy / Admin Lockdown / Orchd Settings (platform-wide)
// ============================================================

router.get("/login-policy/settings", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOrchdLoginPolicySettings(), "Failed to get login policy settings");
});

router.put("/login-policy/settings", async (req: AuthenticatedRequest, res: Response) => {
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setOrchdLoginPolicySettings(req.body);
      await logPolicyAction(req, "enhance_login_policy.settings.update", "Updated login policy settings", req.body);
    },
    "Failed to update login policy settings",
  );
});

router.get("/login-policy/ip-whitelist", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOrchdLoginPolicyIpWhitelist(), "Failed to get login IP whitelist");
});

router.put("/login-policy/ip-whitelist", async (req: AuthenticatedRequest, res: Response) => {
  const ipList = Array.isArray(req.body?.ipList) ? req.body.ipList : null;
  if (!ipList) {
    return res.status(400).json({ error: "ipList must be an array of strings" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setOrchdLoginPolicyIpWhitelist(ipList);
      await logPolicyAction(req, "enhance_login_policy.ip_whitelist.update", "Updated login IP whitelist", { count: ipList.length });
    },
    "Failed to update login IP whitelist",
  );
});

router.get("/login-policy/ip-blacklist", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOrchdLoginPolicyIpBlacklist(), "Failed to get login IP blacklist");
});

router.put("/login-policy/ip-blacklist", async (req: AuthenticatedRequest, res: Response) => {
  const ipList = Array.isArray(req.body?.ipList) ? req.body.ipList : null;
  if (!ipList) {
    return res.status(400).json({ error: "ipList must be an array of strings" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setOrchdLoginPolicyIpBlacklist(ipList);
      await logPolicyAction(req, "enhance_login_policy.ip_blacklist.update", "Updated login IP blacklist", { count: ipList.length });
    },
    "Failed to update login IP blacklist",
  );
});

router.get("/login-policy/email-whitelist", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOrchdLoginPolicyEmailWhitelist(), "Failed to get login email whitelist");
});

router.put("/login-policy/email-whitelist", async (req: AuthenticatedRequest, res: Response) => {
  const emailList = Array.isArray(req.body?.emailList) ? req.body.emailList : null;
  if (!emailList) {
    return res.status(400).json({ error: "emailList must be an array of strings" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setOrchdLoginPolicyEmailWhitelist(emailList);
      await logPolicyAction(req, "enhance_login_policy.email_whitelist.update", "Updated login email whitelist", { count: emailList.length });
    },
    "Failed to update login email whitelist",
  );
});

router.get("/login-policy/email-blacklist", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOrchdLoginPolicyEmailBlacklist(), "Failed to get login email blacklist");
});

router.put("/login-policy/email-blacklist", async (req: AuthenticatedRequest, res: Response) => {
  const emailList = Array.isArray(req.body?.emailList) ? req.body.emailList : null;
  if (!emailList) {
    return res.status(400).json({ error: "emailList must be an array of strings" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setOrchdLoginPolicyEmailBlacklist(emailList);
      await logPolicyAction(req, "enhance_login_policy.email_blacklist.update", "Updated login email blacklist", { count: emailList.length });
    },
    "Failed to update login email blacklist",
  );
});

router.get("/login-policy/admin-lockdown/status", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getAdminLockdownStatus(), "Failed to get admin lockdown status");
});

router.put("/login-policy/admin-lockdown/status", async (req: AuthenticatedRequest, res: Response) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    return res.status(400).json({ error: "enabled must be a boolean" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setAdminLockdownStatus(enabled);
      await logPolicyAction(
        req,
        "enhance_login_policy.admin_lockdown.toggle",
        `${enabled ? "Enabled" : "Disabled"} master-org admin IP lockdown`,
        { enabled },
      );
    },
    "Failed to set admin lockdown status",
  );
});

router.get("/login-policy/admin-lockdown/list", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getAdminLockdownList(), "Failed to get admin lockdown list");
});

router.put("/login-policy/admin-lockdown/list", async (req: AuthenticatedRequest, res: Response) => {
  const list = req.body?.list;
  if (typeof list !== "string") {
    return res.status(400).json({ error: "list must be a newline-separated string" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setAdminLockdownList(list);
      await logPolicyAction(req, "enhance_login_policy.admin_lockdown.list_update", "Updated admin lockdown allowed-IP list");
    },
    "Failed to update admin lockdown list",
  );
});

router.get("/login-policy/prohibited-domains", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getProhibitedDomains(), "Failed to get prohibited domains");
});

router.put("/login-policy/prohibited-domains", async (req: AuthenticatedRequest, res: Response) => {
  const domains = req.body?.domains;
  if (typeof domains !== "string") {
    return res.status(400).json({ error: "domains must be a newline-separated string" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setProhibitedDomains(domains);
      await logPolicyAction(req, "enhance_login_policy.prohibited_domains.update", "Updated platform prohibited domains list");
    },
    "Failed to update prohibited domains",
  );
});

router.get("/login-policy/log-settings", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getOrchdLogSettings(), "Failed to get orchd log settings");
});

router.put("/login-policy/log-settings", async (req: AuthenticatedRequest, res: Response) => {
  const limit = req.body?.limit;
  if (typeof limit !== "string") {
    return res.status(400).json({ error: "limit is required" });
  }
  await handleEnhance(
    res,
    async () => {
      await EnhanceService.setOrchdLogSettings(limit);
      await logPolicyAction(req, "enhance_login_policy.log_settings.update", `Set orchd log level to ${limit}`, { limit });
    },
    "Failed to update orchd log settings",
  );
});

// ============================================================
// Security Reports (read-only)
// ============================================================

router.get("/reports/blocked-ips", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getLoginPolicyBlockedIps(), "Failed to get blocked IP report");
});

router.get("/reports/blocked-logins", async (_req: Request, res: Response) => {
  await handleEnhance(res, () => EnhanceService.getLoginPolicyBlockedLogins(), "Failed to get blocked login report");
});

export default router;
