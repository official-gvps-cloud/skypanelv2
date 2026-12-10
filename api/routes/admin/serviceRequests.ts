/**
 * Admin service work queues.
 * GET  /api/admin/service-requests
 * POST /api/admin/service-requests
 * GET  /api/admin/service-requests/:id
 * POST /api/admin/service-requests/:id/approve
 * POST /api/admin/service-requests/:id/reject
 * POST /api/admin/service-requests/:id/complete
 */
import express, { type Response } from "express";
import { authenticateToken, requireAdmin, type AuthenticatedRequest } from "../../middleware/auth.js";
import {
  createServiceRequest,
  getServiceRequestById,
  isServiceRequestType,
  listServiceRequests,
  ServiceRequestError,
  transitionServiceRequest,
} from "../../services/serviceRequestService.js";
import { listServicesForOrganization } from "../../services/serviceRequestActions.js";
import { ValidationPatterns } from "../../lib/validation.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

function handleError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof ServiceRequestError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

router.get("/", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const result = await listServiceRequests({
      kind: req.query.kind,
      status: req.query.status,
      organizationId: req.query.organization_id,
      serviceType: req.query.service_type,
      serviceId: req.query.service_id,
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

router.post("/", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const request = await createServiceRequest({
      organizationId: req.body?.organization_id,
      serviceType: req.body?.service_type,
      serviceId: req.body?.service_id,
      kind: req.body?.kind,
      payload: req.body?.payload,
      requestedBy: userId,
      actorUserId: userId,
      source: "admin",
      req,
    });
    res.status(201).json({ success: true, request });
  } catch (error) {
    handleError(res, error, "Failed to create service request");
  }
});

router.get("/services", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const organizationId = req.query.organization_id;
    const serviceType = req.query.service_type;
    if (typeof organizationId !== "string" || !ValidationPatterns.uuid.test(organizationId)) {
      res.status(400).json({ error: "organization_id must be a valid UUID" });
      return;
    }
    if (!isServiceRequestType(serviceType)) {
      res.status(400).json({ error: "service_type must be vps, hosting, or platform" });
      return;
    }
    const services = await listServicesForOrganization({
      organizationId,
      serviceType,
    });
    res.json({ success: true, services });
  } catch (error) {
    handleError(res, error, "Failed to list services");
  }
});

router.get("/:id", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const request = await getServiceRequestById(req.params.id);
    res.json({ success: true, request });
  } catch (error) {
    handleError(res, error, "Failed to load service request");
  }
});

router.post("/:id/approve", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const request = await transitionServiceRequest({
      id: req.params.id,
      action: "approve",
      actorUserId: userId,
      reviewNote: req.body?.review_note,
      req,
    });
    res.json({ success: true, request });
  } catch (error) {
    handleError(res, error, "Failed to approve service request");
  }
});

router.post("/:id/reject", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const request = await transitionServiceRequest({
      id: req.params.id,
      action: "reject",
      actorUserId: userId,
      reviewNote: req.body?.review_note,
      req,
    });
    res.json({ success: true, request });
  } catch (error) {
    handleError(res, error, "Failed to reject service request");
  }
});

router.post("/:id/complete", async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const request = await transitionServiceRequest({
      id: req.params.id,
      action: "complete",
      actorUserId: userId,
      reviewNote: req.body?.review_note,
      req,
    });
    res.json({ success: true, request });
  } catch (error) {
    handleError(res, error, "Failed to complete service request");
  }
});

export default router;
