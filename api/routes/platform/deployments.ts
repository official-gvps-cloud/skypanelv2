import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import { getAppForViewer, PlatformAppError } from '../../services/platformAppService.js';
import {
  isAgentConnected,
  registerStreamListener,
  unregisterStreamListener,
} from '../../services/platformAgentBridge.js';
import {
  cancelQueuedPlatformDeployment,
  PlatformJobCancelError,
} from '../../services/platformJobs.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/apps/:id/deployments', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    // Authorize via the app, then list by the app's own org so cross-org
    // admin viewers see the owning org's deployments, never their own.
    const app = await getAppForViewer(req.params.id, user);
    const result = await query(
      `SELECT id, source, commit_sha, image_digest, image_ref, rollback_of, status, error_message,
              created_at, started_at, finished_at,
              (log_text IS NOT NULL AND length(log_text) > 0) AS has_log
       FROM platform_deployments
       WHERE app_id = $1 AND organization_id = $2
       ORDER BY created_at DESC
       LIMIT 50`,
      [app.id, app.organization_id],
    );
    res.json({ deployments: result.rows });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list deployments' });
  }
});

router.get('/deployments/:id', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const result = await query(
      `SELECT id, app_id, organization_id, source, commit_sha, image_digest, image_ref,
              rollback_of, status, log_text, error_message, created_by,
              started_at, finished_at, created_at
       FROM platform_deployments WHERE id = $1`,
      [req.params.id],
    );
    const deployment = result.rows[0];
    if (!deployment || (user.role !== 'admin' && deployment.organization_id !== user.organizationId)) {
      return res.status(404).json({ error: 'Deployment not found' });
    }
    res.json({ deployment });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load deployment' });
  }
});

/**
 * Live deploy log over SSE. Frames ride the existing agent mux as `log.chunk`
 * with streamId = deployment id. EventSource uses the cookie session the same
 * way compose / host log streams do — never a query-string token.
 */
router.get('/apps/:id/deployments/:deploymentId/logs/stream', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const app = await getAppForViewer(req.params.id, user);
    const deployment = (await query(
      `SELECT id, app_id, status, log_text, error_message
       FROM platform_deployments
       WHERE id = $1 AND app_id = $2 AND organization_id = $3`,
      [req.params.deploymentId, app.id, app.organization_id],
    )).rows[0];
    if (!deployment) return res.status(404).json({ error: 'Deployment not found' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const live = deployment.status === 'queued' || deployment.status === 'running';
    if (deployment.log_text) {
      res.write(`data: ${JSON.stringify({ data: deployment.log_text })}\n\n`);
    }
    if (!live) {
      if (deployment.error_message) {
        res.write(`event: logerror\ndata: ${JSON.stringify({ message: deployment.error_message })}\n\n`);
      }
      res.write(`event: end\ndata: ${JSON.stringify({ replay: true })}\n\n`);
      res.end();
      return;
    }
    if (!isAgentConnected(app.server_id)) {
      res.write(`event: logerror\ndata: ${JSON.stringify({ message: 'Agent is offline. Waiting for the server to reconnect…' })}\n\n`);
    }

    const streamId = String(deployment.id);
    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      unregisterStreamListener(streamId, onFrame);
    };
    // A client that already severed its connection leaves res.destroyed true
    // well before writableEnded flips (that only happens once we call
    // res.end() ourselves). Writing to it anyway throws asynchronously with
    // no listener, which crashes the whole process — this is the safety net.
    res.on('error', () => cleanup());
    const onFrame = (msg: Record<string, unknown>) => {
      if (res.writableEnded || res.destroyed) return;
      if (msg.type === 'log.chunk') {
        res.write(`data: ${JSON.stringify({ data: msg.data })}\n\n`);
        return;
      }
      if (msg.type === 'job.result') {
        if (msg.status === 'failed' && msg.error) {
          res.write(`event: logerror\ndata: ${JSON.stringify({ message: msg.error })}\n\n`);
        }
        res.write(`event: end\ndata: ${JSON.stringify({ status: msg.status })}\n\n`);
        res.end();
        cleanup();
      }
    };

    registerStreamListener(streamId, app.server_id, onFrame);

    const heartbeat = setInterval(() => { if (!res.writableEnded && !res.destroyed) res.write(':heartbeat\n\n'); }, 20000);
    req.on('close', () => { clearInterval(heartbeat); cleanup(); });
    req.on('aborted', () => { clearInterval(heartbeat); cleanup(); });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to stream deploy log' });
  }
});

router.post('/apps/:id/deployments/:deploymentId/cancel', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const job = await cancelQueuedPlatformDeployment({
      appId: req.params.id,
      deploymentId: req.params.deploymentId,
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
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to cancel deployment' });
  }
});

export default router;
