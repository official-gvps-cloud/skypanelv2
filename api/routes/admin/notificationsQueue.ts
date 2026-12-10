/**
 * Admin outbound email notification queue.
 * Mounted at /api/admin/notification-queue — deliberately not /api/notifications
 * (that prefix is the customer SSE stream).
 *
 * GET  /api/admin/notification-queue
 * POST /api/admin/notification-queue/retry-all-failed
 * POST /api/admin/notification-queue/:id/retry
 */
import express, { type Response } from "express";
import { param, query as queryParam, validationResult } from "express-validator";
import {
  authenticateToken,
  requireAdmin,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  list,
  retry,
  retryAllFailed,
  type NotificationQueueStatus,
} from "../../services/notificationQueueService.js";
import { logActivity } from "../../services/activityLogger.js";

const router = express.Router();

const statuses: NotificationQueueStatus[] = [
  "pending",
  "sending",
  "sent",
  "failed",
];

router.use(authenticateToken, requireAdmin);

router.get(
  "/",
  [
    queryParam("status").optional().isIn(statuses),
    queryParam("limit").optional().isInt({ min: 1, max: 100 }),
    queryParam("offset").optional().isInt({ min: 0 }),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Validation failed",
        errors: errors.array(),
        code: "VALIDATION_ERROR",
        timestamp: new Date().toISOString(),
      });
    }

    try {
      const result = await list({
        status: req.query.status as NotificationQueueStatus | undefined,
        limit:
          typeof req.query.limit === "string"
            ? Number(req.query.limit)
            : undefined,
        offset:
          typeof req.query.offset === "string"
            ? Number(req.query.offset)
            : undefined,
      });
      res.json(result);
    } catch (error) {
      console.error("Admin notification queue list failed:", error);
      sendSafeErrorResponse(res, error, 500, {
        fallbackMessage: "Failed to load notification queue",
      });
    }
  },
);

router.post(
  "/retry-all-failed",
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const retried = await retryAllFailed();

      if (req.user && retried > 0) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId,
            eventType: "notification_queue.retry_all",
            entityType: "email_notification",
            message: `Retried ${retried} failed queued emails`,
            status: "info",
            metadata: { retried },
            suppressNotification: true,
          },
          req,
        );
      }

      res.json({ retried });
    } catch (error) {
      console.error("Admin notification queue retry-all failed:", error);
      sendSafeErrorResponse(res, error, 500, {
        fallbackMessage: "Failed to retry failed notifications",
      });
    }
  },
);

router.post(
  "/:id/retry",
  [param("id").isUUID()],
  async (req: AuthenticatedRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Validation failed",
        errors: errors.array(),
        code: "VALIDATION_ERROR",
        timestamp: new Date().toISOString(),
      });
    }

    try {
      const notification = await retry(req.params.id);
      if (!notification) {
        return res.status(409).json({
          error: "Only failed notifications can be retried",
        });
      }

      if (req.user) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: notification.organization_id,
            eventType: "notification_queue.retry",
            entityType: "email_notification",
            entityId: notification.id,
            message: `Retried queued email to ${notification.to_email}`,
            status: "info",
            metadata: { template: notification.template },
            suppressNotification: true,
          },
          req,
        );
      }

      res.json({ notification });
    } catch (error) {
      console.error("Admin notification queue retry failed:", error);
      sendSafeErrorResponse(res, error, 500, {
        fallbackMessage: "Failed to retry notification",
      });
    }
  },
);

export default router;
