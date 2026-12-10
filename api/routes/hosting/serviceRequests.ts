/**
 * Customer service-request routes for Enhance hosting subscriptions.
 * GET  /api/hosting/services/:id/service-requests
 * POST /api/hosting/services/:id/service-requests
 */
import express, { type Request, type Response } from "express";
import { authenticateToken, requireOrganization, type AuthenticatedRequest } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import {
  createServiceRequest,
  listServiceRequests,
  ServiceRequestError,
} from "../../services/serviceRequestService.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

function handleError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof ServiceRequestError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

router.get(
  "/services/:id/service-requests",
  requireOrgPermission("hosting_view"),
  async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    const organizationId = user?.organizationId;
    if (!organizationId) {
      res.status(401).json({ error: "Authentication and organization context required" });
      return;
    }
    try {
      const result = await listServiceRequests({
        organizationId,
        serviceType: "hosting",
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
  },
);

router.post(
  "/services/:id/service-requests",
  requireOrgPermission("hosting_manage"),
  async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user;
    const userId = user?.id;
    const organizationId = user?.organizationId;
    if (!userId || !organizationId) {
      res.status(401).json({ error: "Authentication and organization context required" });
      return;
    }
    try {
      const request = await createServiceRequest({
        organizationId,
        serviceType: "hosting",
        serviceId: req.params.id,
        kind: req.body?.kind,
        payload: req.body?.payload,
        requestedBy: userId,
        actorUserId: userId,
        source: "customer",
        req,
      });
      res.status(201).json({ success: true, request });
    } catch (error) {
      handleError(res, error, "Failed to create service request");
    }
  },
);

export default router;
