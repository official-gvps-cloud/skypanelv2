import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import { cancelQueuedPlatformJob, PlatformJobCancelError } from '../../services/platformJobs.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/servers/:id/jobs', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const owned = await query(
      `SELECT 1 FROM platform_servers WHERE id = $1 AND organization_id = $2`,
      [req.params.id, organizationId],
    );
    if (!owned.rows.length) return res.status(404).json({ error: 'Server not found' });
    const result = await query(
      `SELECT id, action, status, acked_at, finished_at, error_message, log_text, created_at
       FROM platform_jobs WHERE server_id = $1
       ORDER BY created_at DESC LIMIT 50`,
      [req.params.id],
    );
    res.json({ jobs: result.rows });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list jobs' });
  }
});

router.get('/jobs/:id', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const result = await query(
      `SELECT j.id, j.action, j.status, j.acked_at, j.finished_at, j.error_message, j.log_text, j.created_at, j.app_id, j.server_id
       FROM platform_jobs j
       JOIN platform_servers s ON s.id = j.server_id
       WHERE j.id = $1 AND s.organization_id = $2`,
      [req.params.id, organizationId],
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Job not found' });
    res.json({ job: result.rows[0] });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load job' });
  }
});

router.post('/jobs/:id/cancel', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const job = await cancelQueuedPlatformJob({
      jobId: req.params.id,
      organizationId: user.organizationId!,
      reason: 'Cancelled by user',
    });
    await logActivity({
      userId: user.id,
      organizationId: user.organizationId ?? null,
      eventType: 'platform.job.cancelled',
      entityType: 'platform_job',
      entityId: job.id,
      message: `Cancelled queued App Platform job ${job.action} (${job.id})`,
      status: 'warning',
      metadata: { jobId: job.id, deploymentId: job.deployment_id, appId: job.app_id, action: job.action },
    });
    res.json({ job });
  } catch (error) {
    if (error instanceof PlatformJobCancelError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to cancel job' });
  }
});

export default router;
