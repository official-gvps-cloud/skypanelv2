import express, { type Request, type Response } from "express";
import { authenticateToken, type AuthenticatedRequest } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { resolveHostingContext } from "../../lib/hostingRouteHelpers.js";
import { EnhanceService } from "../../services/enhanceService.js";
import { RoleService } from "../../services/roles.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

interface OpenclawProviderKeys {
  openAi?: string;
  xAi?: string;
  anthropic?: string;
  gemini?: string;
  openrouter?: string;
}

/**
 * Whether the caller holds `hosting_manage` for this org. Used to decide
 * whether raw secrets (gateway token, provider keys) are returned or redacted.
 * Admins always pass.
 */
async function canManage(req: Request): Promise<boolean> {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.id || !user?.organizationId) return false;
  if (user.role === "admin") return true;
  return RoleService.checkPermission(user.id, user.organizationId, "hosting_manage");
}

// GET /:id/info — OpenClaw install info.
// Raw access token only for hosting_manage; viewers get tokenPresent.
// Enhance 12.25.8+ always requires device pairing — there is no
// device_auth_enabled toggle anymore (field ignored if still present).
router.get("/:id/info", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  try {
    const info = await EnhanceService.getOpenclawInfo(ctx.websiteId);
    const manage = await canManage(req);
    if (manage) {
      const { device_auth_enabled: _removed, ...rest } = (info ?? {}) as Record<string, unknown>;
      res.json(rest);
    } else {
      const token = (info as { token?: string } | null)?.token;
      res.json({ tokenPresent: Boolean(token) });
    }
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get OpenClaw info" });
  }
});

// GET /:id/sso — returns { url } for SSO into the OpenClaw dashboard.
// Gated at hosting_manage because it grants full dashboard access.
router.get("/:id/sso", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  try {
    const url = await EnhanceService.getOpenclawSsoUrl(ctx.websiteId);
    res.json({ url });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get OpenClaw SSO URL" });
  }
});

// GET /:id/devices — list pending + paired devices
router.get("/:id/devices", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  try {
    const devices = await EnhanceService.getOpenclawDevices(ctx.websiteId);
    res.json(devices ?? { pending: [], paired: [] });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get OpenClaw devices" });
  }
});

// PUT /:id/devices/approve — approve a pending device by requestId
router.put("/:id/devices/approve", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  const { requestId } = req.body ?? {};
  if (typeof requestId !== "string" || !requestId.trim()) {
    return res.status(400).json({ error: "requestId is required" });
  }
  try {
    await EnhanceService.approveOpenclawDevice(ctx.websiteId, requestId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to approve device" });
  }
});

// POST /:id/rotate-token — rotate the access token; returns { token }
router.post("/:id/rotate-token", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  try {
    const token = await EnhanceService.rotateOpenclawToken(ctx.websiteId);
    res.json({ token });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to rotate token" });
  }
});

// GET /:id/provider-keys — list configured provider API keys.
// Managers get raw values; viewers get presence-only booleans (e.g.
// { openAi: true, anthropic: false }) so the UI can show "Set" badges
// without leaking secret material.
router.get("/:id/provider-keys", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  try {
    const keys = await EnhanceService.getOpenclawProviderKeys(ctx.websiteId);
    const manage = await canManage(req);
    if (manage) {
      res.json(keys ?? {});
    } else {
      const masked: Record<string, boolean> = {};
      for (const key of ["openAi", "xAi", "anthropic", "gemini", "openrouter"] as const) {
        masked[key] = Boolean((keys as any)?.[key]);
      }
      res.json(masked);
    }
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get provider keys" });
  }
});

// PUT /:id/provider-keys — set provider API keys (forwards known keys only)
router.put("/:id/provider-keys", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  const body = (req.body ?? {}) as OpenclawProviderKeys;
  const payload: OpenclawProviderKeys = {};
  for (const key of ["openAi", "xAi", "anthropic", "gemini", "openrouter"] as const) {
    if (typeof body[key] === "string") payload[key] = body[key];
  }
  try {
    await EnhanceService.setOpenclawProviderKeys(ctx.websiteId, payload);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to set provider keys" });
  }
});

// GET /:id/models — list available OpenClaw agents for the App Manager.
// Backs the agent picker in the App Manager (NOT the chat UI — the chat UI
// fetches both agents and real models directly over its WS bridge via the
// `agents.list` and `models.list` RPCs). Returns { models: [{id, label}] }
// where each entry is an agent (historically misnamed "models"). On any
// gateway failure, falls back to a single "Default agent" entry so the UI
// always has a selector — never 500.
router.get("/:id/models", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const ctx = await resolveHostingContext(req, res);
  if (!ctx) return;
  try {
    const models = await EnhanceService.getOpenclawModels(ctx.websiteId, ctx.enhanceOrgId);
    res.json({ models });
  } catch (error: any) {
    console.warn("[openclaw] /models fallback:", error?.message || error);
    res.json({ models: [{ id: "main", label: "Default agent" }] });
  }
});

export default router;
