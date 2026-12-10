import express, { type Request, type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import {
  cancelPendingProvisioningJob,
  dismissFailedProvisioningJob,
  getProvisioningJob,
  listProvisioningJobs,
  processProvisioningJobById,
  retryAllFailedProvisioningJobs,
  retryProvisioningJob,
  type ProvisioningJobStatus,
} from "../../services/provisioningQueueService.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();
router.use(authenticateToken, requireAdmin);

const JOB_STATUSES: ReadonlySet<string> = new Set([
  "pending",
  "running",
  "succeeded",
  "failed",
]);

const isMissingTableError = (err: any): boolean => {
  const msg = (err?.message || "").toLowerCase();
  return (
    msg.includes("could not find the table") ||
    (msg.includes("relation") && msg.includes("does not exist")) ||
    msg.includes("schema cache")
  );
};

/**
 * GET /api/admin/provisioning/jobs?status=&provider=&limit=&offset=
 * Queue listing plus global per-status counts for the filter bar.
 */
router.get(
  "/jobs",
  async (req: Request, res: Response) => {
    try {
      const status =
        typeof req.query.status === "string" && JOB_STATUSES.has(req.query.status)
          ? (req.query.status as ProvisioningJobStatus)
          : undefined;
      const provider =
        typeof req.query.provider === "string" && req.query.provider.trim()
          ? req.query.provider.trim()
          : undefined;
      const limit =
        typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
      const offset =
        typeof req.query.offset === "string" ? Number(req.query.offset) : undefined;

      const result = await listProvisioningJobs({
        status,
        provider,
        limit: Number.isFinite(limit) ? limit : undefined,
        offset: Number.isFinite(offset) ? offset : undefined,
      });
      res.json(result);
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({
          jobs: [],
          total: 0,
          summary: { pending: 0, running: 0, succeeded: 0, failed: 0 },
        });
      }
      console.error("Admin provisioning jobs list error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to load provisioning jobs",
      });
    }
  },
);

/**
 * POST /api/admin/provisioning/jobs/retry-all-failed
 * Reset every failed job to pending with a fresh attempt budget; the
 * background worker drains them. Declared before /jobs/:id/retry so the
 * literal path always wins.
 */
router.post(
  "/jobs/retry-all-failed",
  async (req: Request, res: Response) => {
    try {
      const actorUserId = (req as Request & { user?: { id?: string } }).user?.id ?? null;
      const result = await retryAllFailedProvisioningJobs(actorUserId);
      res.json(result);
    } catch (err: any) {
      console.error("Admin provisioning retry-all-failed error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to retry failed provisioning jobs",
      });
    }
  },
);

/**
 * POST /api/admin/provisioning/jobs/:id/retry
 * One-click retry: reset to pending, then drain immediately for instant
 * feedback. A failure reschedules the job with backoff for the worker, so the
 * response carries the latest job row plus any error message.
 */
router.post(
  "/jobs/:id/retry",
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const actorUserId = (req as Request & { user?: { id?: string } }).user?.id ?? null;

      await retryProvisioningJob(id, actorUserId);

      let processError: string | null = null;
      try {
        await processProvisioningJobById(id, { rescheduleOnFailure: true });
      } catch (err: any) {
        processError = err?.message ?? "Provisioning job failed";
      }

      const job = await getProvisioningJob(id);
      res.json({ job, processError });
    } catch (err: any) {
      const message = err?.message ?? "Failed to retry provisioning job";
      if (message.includes("not found")) {
        return res.status(404).json({ error: message });
      }
      if (message.includes("Only failed")) {
        return res.status(400).json({ error: message });
      }
      console.error("Admin provisioning retry error:", err);
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to retry provisioning job",
      });
    }
  },
);

router.post(
  "/jobs/:id/cancel",
  async (req: Request, res: Response) => {
    try {
      const actorUserId = (req as Request & { user?: { id?: string } }).user?.id ?? null;
      const job = await cancelPendingProvisioningJob(req.params.id, actorUserId);
      res.json({ job });
    } catch (err: any) {
      const message = err?.message ?? "Failed to cancel provisioning job";
      if (message.includes("not found")) {
        return res.status(404).json({ error: message });
      }
      if (message.includes("Only pending")) {
        return res.status(400).json({ error: message });
      }
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to cancel provisioning job",
      });
    }
  },
);

router.post(
  "/jobs/:id/dismiss",
  async (req: Request, res: Response) => {
    try {
      const actorUserId = (req as Request & { user?: { id?: string } }).user?.id ?? null;
      const job = await dismissFailedProvisioningJob(req.params.id, actorUserId);
      res.json({ job });
    } catch (err: any) {
      const message = err?.message ?? "Failed to dismiss provisioning job";
      if (message.includes("not found")) {
        return res.status(404).json({ error: message });
      }
      if (message.includes("Only failed")) {
        return res.status(400).json({ error: message });
      }
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to dismiss provisioning job",
      });
    }
  },
);

export default router;
