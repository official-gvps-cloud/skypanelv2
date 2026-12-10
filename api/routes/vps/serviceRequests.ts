/**
 * Customer service-request routes for VPS instances.
 * GET  /api/vps/:id/service-requests
 * POST /api/vps/:id/service-requests
 *
 * Parent router already applies authenticateToken + requireOrganization.
 */
import express, { type Request, type Response } from "express";
import { RoleService } from "../../services/roles.js";
import {
  createServiceRequest,
  listServiceRequests,
  ServiceRequestError,
} from "../../services/serviceRequestService.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";

const router = express.Router();

function handleError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof ServiceRequestError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

async function resolveCustomerOrg(
  req: Request,
  res: Response,
  permission: "vps_view" | "vps_manage",
): Promise<{ userId: string; organizationId: string } | null> {
  const user = (req as AuthenticatedRequest).user;
  const userId = user?.id;
  const organizationId = user?.organizationId;
  if (!userId || !organizationId) {
    res.status(401).json({ error: "Authentication and organization context required" });
    return null;
  }
  if (user.role !== "admin") {
    const ok = await RoleService.checkPermission(userId, organizationId, permission);
    if (!ok) {
      res.status(403).json({ error: "Insufficient permissions", required: permission });
      return null;
    }
  }
  return { userId, organizationId };
}

router.get("/:id/service-requests", async (req: Request, res: Response): Promise<void> => {
  const ctx = await resolveCustomerOrg(req, res, "vps_view");
  if (!ctx) return;
  try {
    const result = await listServiceRequests({
      organizationId: ctx.organizationId,
      serviceType: "vps",
      serviceId: req.params.id,
      kind: req.query.kind,
      status: req.query.status,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json({
      success: true,
      requests: result.requests,
      total: result.total,
      summary: result.summary,
    });
  } catch (error) {
    handleError(res, error, "Failed to list service requests");
  }
});

router.post("/:id/service-requests", async (req: Request, res: Response): Promise<void> => {
  const ctx = await resolveCustomerOrg(req, res, "vps_manage");
  if (!ctx) return;
  try {
    const request = await createServiceRequest({
      organizationId: ctx.organizationId,
      serviceType: "vps",
      serviceId: req.params.id,
      kind: req.body?.kind,
      payload: req.body?.payload,
      requestedBy: ctx.userId,
      actorUserId: ctx.userId,
      source: "customer",
      req,
    });
    res.status(201).json({ success: true, request });
  } catch (error) {
    handleError(res, error, "Failed to create service request");
  }
});

export default router;
