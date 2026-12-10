import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import {
  PlatformAppError,
  createPlatformApp,
  enqueueDeploy,
  omitEnvEnc,
  getOrgApp,
  getAppEnvForViewer,
  getAppForViewer,
  getServerForViewer,
  patchAppEnv,
  updatePlatformAppSource,
  startPlatformApp,
  deletePlatformApp,
  rollbackDeployment,
  setResourceLimits,
  setRestartPolicy,
} from '../../services/platformAppService.js';
import { enqueuePlatformJob } from '../../services/platformJobs.js';
import { logActivity } from '../../services/activityLogger.js';
import { config } from '../../config/index.js';
import { generateOpaqueToken, hashPlatformToken } from '../../lib/platformTokens.js';
import {
  isAgentConnected,
  registerStreamListener,
  sendControlJob,
  sendToAgent,
  unregisterStreamListener,
} from '../../services/platformAgentBridge.js';
import crypto from 'crypto';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

router.get('/servers/:id/apps', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    // Authorize via the server first, then list apps by the server's own org
    // so cross-org admin viewers see the owning org's apps, never their own.
    const server = await getServerForViewer(req.params.id, user);
    const result = await query(
      `SELECT a.*,
              (SELECT hostname FROM platform_app_domains d WHERE d.app_id = a.id AND d.is_primary = true LIMIT 1) AS primary_hostname
       FROM platform_apps a
       WHERE a.server_id = $1 AND a.organization_id = $2 AND a.status <> 'deleted'
       ORDER BY a.created_at DESC`,
      [server.id, server.organization_id],
    );
    res.json({ apps: result.rows.map((row) => omitEnvEnc(row)) });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list apps' });
  }
});

router.post('/servers/:id/apps', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const kind = req.body?.kind;
    if (!['git', 'image', 'template'].includes(kind)) {
      return res.status(400).json({ error: 'kind must be git, image, or template' });
    }
    const app = await createPlatformApp({
      organizationId: user.organizationId!,
      userId: user.id,
      serverId: req.params.id,
      kind,
      name: String(req.body?.name || '').trim(),
      slug: String(req.body?.slug || '').trim().toLowerCase(),
      image: req.body?.image,
      gitRepo: req.body?.gitRepo,
      gitBranch: req.body?.gitBranch,
      dockerfilePath: req.body?.dockerfilePath,
      templateId: req.body?.templateId,
      env: req.body?.env,
      registryUser: req.body?.registryUser,
      registryPassword: req.body?.registryPassword,
      webService: req.body?.webService,
      webPort: req.body?.webPort ? Number(req.body.webPort) : undefined,
      extraPorts: Array.isArray(req.body?.extraPorts) ? req.body.extraPorts : undefined,
    });
    const deploy = await enqueueDeploy({
      appId: app.id,
      organizationId: user.organizationId!,
      userId: user.id,
      source: kind === 'template' ? 'template' : 'manual',
    });
    res.status(201).json({ app: omitEnvEnc(app), deployment: deploy });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to create app' });
  }
});

router.get('/apps/:id', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const app = await getAppForViewer(req.params.id, user);
    const domains = await query(`SELECT * FROM platform_app_domains WHERE app_id = $1 ORDER BY kind, hostname`, [app.id]);
    res.json({ app: omitEnvEnc(app), domains: domains.rows });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load app' });
  }
});

router.get('/apps/:id/env', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const env = await getAppEnvForViewer(req.params.id, user);
    res.json({ env });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load env' });
  }
});

router.patch('/apps/:id/source', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const result = await updatePlatformAppSource({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      image: req.body?.image,
      webService: req.body?.webService,
      webPort: req.body?.webPort,
      extraPorts: req.body?.extraPorts,
      registryUser: req.body?.registryUser,
      registryPassword: req.body?.registryPassword,
      redeploy: Boolean(req.body?.redeploy),
    });
    res.json({ app: omitEnvEnc(result.app), deployment: result.deployment });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update app source' });
  }
});

router.patch('/apps/:id/env', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const env = req.body?.env;
    if (!env || typeof env !== 'object' || Array.isArray(env)) {
      return res.status(400).json({ error: 'env object is required' });
    }
    const deployment = await patchAppEnv({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      env,
      redeploy: Boolean(req.body?.redeploy),
    });
    res.json({ ok: true, deployment });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update env' });
  }
});

router.post('/apps/:id/deploy', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const deployment = await enqueueDeploy({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      source: 'manual',
      gitSha: req.body?.gitSha,
    });
    res.status(202).json({ deployment });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to deploy' });
  }
});

/**
 * Deploy webhook management. The secret token is stored SHA-256 hashed and the
 * plaintext is returned exactly once — on generate/rotate only. GET never
 * returns it.
 */
function deployWebhookUrl(appId: string): string {
  const base = String(config.CLIENT_URL || '').replace(/\/+$/, '');
  return `${base}/api/platform/deploy/${appId}`;
}

router.get('/apps/:id/deploy-webhook', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const app = await getAppForViewer(req.params.id, user);
    res.json({
      enabled: Boolean(app.deploy_webhook_token_hash),
      url: deployWebhookUrl(app.id),
      createdAt: app.deploy_webhook_created_at || null,
      rotatedAt: app.deploy_webhook_rotated_at || null,
      lastUsedAt: app.deploy_webhook_last_used_at || null,
    });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load deploy webhook' });
  }
});

router.post('/apps/:id/deploy-webhook/rotate', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const app = await getOrgApp(req.params.id, organizationId);
    const isFirst = !app.deploy_webhook_token_hash;
    const token = `spdw_${generateOpaqueToken(32)}`;
    await query(
      `UPDATE platform_apps
       SET deploy_webhook_token_hash = $2,
           deploy_webhook_created_at = COALESCE(deploy_webhook_created_at, now()),
           deploy_webhook_rotated_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [app.id, hashPlatformToken(token)],
    );
    await logActivity({
      userId: user.id,
      organizationId,
      eventType: isFirst ? 'platform.app.webhook_created' : 'platform.app.webhook_rotated',
      entityType: 'platform_app',
      entityId: app.id,
      message: isFirst
        ? `Deploy webhook created for ${app.name}`
        : `Deploy webhook token rotated for ${app.name}`,
      status: 'info',
    });
    res.json({ token, url: deployWebhookUrl(app.id) });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to rotate deploy webhook' });
  }
});

router.delete('/apps/:id/deploy-webhook', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const app = await getOrgApp(req.params.id, organizationId);
    await query(
      `UPDATE platform_apps
       SET deploy_webhook_token_hash = NULL,
           deploy_webhook_last_used_at = NULL,
           updated_at = now()
       WHERE id = $1`,
      [app.id],
    );
    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.app.webhook_revoked',
      entityType: 'platform_app',
      entityId: app.id,
      message: `Deploy webhook revoked for ${app.name}`,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to revoke deploy webhook' });
  }
});

router.post('/apps/:id/stop', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const app = await getOrgApp(req.params.id, organizationId);
    await enqueuePlatformJob({ serverId: app.server_id, appId: app.id, action: 'app.stop', payload: { appId: app.id } });
    await query(`UPDATE platform_apps SET status = 'stopped', updated_at = now() WHERE id = $1`, [app.id]);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to stop app' });
  }
});

router.post('/apps/:id/start', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    await startPlatformApp(req.params.id, organizationId);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to start app' });
  }
});

router.post('/apps/:id/restart', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const app = await getOrgApp(req.params.id, organizationId);
    await enqueuePlatformJob({ serverId: app.server_id, appId: app.id, action: 'app.restart', payload: { appId: app.id } });
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to restart app' });
  }
});

router.delete('/apps/:id', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    await deletePlatformApp(req.params.id, user.organizationId!, user.id);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to delete app' });
  }
});

router.get('/apps/:id/logs', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const app = await getOrgApp(req.params.id, organizationId);
    const existingJobId = typeof req.query.jobId === 'string' ? req.query.jobId : '';
    let jobId = existingJobId;
    if (jobId) {
      const owned = await query(
        `SELECT id, status, log_text, error_message
         FROM platform_jobs
         WHERE id = $1 AND app_id = $2 AND action = 'app.logs'`,
        [jobId, app.id],
      );
      if (!owned.rows.length) return res.status(404).json({ error: 'Log job not found' });
      const row = owned.rows[0];
      const done = row.status === 'succeeded' || row.status === 'failed';
      return res.json({
        log: row.log_text || row.error_message || '',
        queued: !done,
        jobId,
        status: row.status,
      });
    }
    const queued = await enqueuePlatformJob({
      serverId: app.server_id,
      appId: app.id,
      action: 'app.logs',
      payload: { appId: app.id, tail: 200 },
    });
    jobId = queued.id;
    const deadline = Date.now() + 1500;
    while (Date.now() < deadline) {
      const row = (await query(
        `SELECT status, log_text, error_message FROM platform_jobs WHERE id = $1`,
        [jobId],
      )).rows[0];
      if (row && (row.status === 'succeeded' || row.status === 'failed')) {
        return res.json({
          log: row.log_text || row.error_message || '',
          queued: false,
          jobId,
          status: row.status,
        });
      }
      await sleep(200);
    }
    res.json({ log: '', queued: true, jobId });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load logs' });
  }
});

/** On-demand compose HEALTHCHECK state — separate from platform_apps.status, which only reflects the last deploy outcome. */
router.get('/apps/:id/health', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const app = await getAppForViewer(req.params.id, user);
    if (app.status !== 'running') {
      return res.json({ health: 'none', state: app.status, queued: false });
    }
    const queued = await enqueuePlatformJob({
      serverId: app.server_id,
      appId: app.id,
      action: 'app.health',
      payload: { appId: app.id, webService: app.web_service || undefined },
    });
    const deadline = Date.now() + 1500;
    while (Date.now() < deadline) {
      const row = (await query(
        `SELECT status, log_text, error_message FROM platform_jobs WHERE id = $1`,
        [queued.id],
      )).rows[0];
      if (row && (row.status === 'succeeded' || row.status === 'failed')) {
        if (row.status === 'failed') {
          return res.json({ health: 'none', state: 'unknown', error: row.error_message, queued: false });
        }
        let parsed: { health?: string; state?: string } = {};
        try { parsed = JSON.parse(row.log_text || '{}'); } catch { /* ignore */ }
        return res.json({ health: parsed.health || 'none', state: parsed.state || 'unknown', queued: false });
      }
      await sleep(200);
    }
    res.json({ health: 'none', state: 'unknown', queued: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load health' });
  }
});

/**
 * Live tail over SSE. EventSource can't send an Authorization header;
 * `authenticateToken` (applied to this whole router) already falls back to
 * the HttpOnly cookie when there's no Bearer header, so no separate auth
 * middleware is needed here.
 */
router.get('/apps/:id/logs/stream', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const app = await getAppForViewer(req.params.id, user);
    if (!isAgentConnected(app.server_id)) {
      return res.status(503).json({ error: 'Agent is offline' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const streamId = crypto.randomUUID();
    const tail = Number(req.query.tail) > 0 ? Number(req.query.tail) : 200;
    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      unregisterStreamListener(streamId);
      sendControlJob(app.server_id, 'app.logs.stop', { streamId });
    };
    // A client that already severed its connection leaves res.destroyed true
    // well before writableEnded flips (that only happens once we call
    // res.end() ourselves). Writing to it anyway throws asynchronously with
    // no listener, which crashes the whole process — this is the safety net.
    res.on('error', () => cleanup());

    registerStreamListener(streamId, app.server_id, (msg) => {
      if (res.writableEnded || res.destroyed) return;
      if (msg.type === 'job.result' && msg.status === 'failed') {
        res.write(`event: logerror\ndata: ${JSON.stringify({ message: msg.error })}\n\n`);
        return;
      }
      if (msg.type === 'log.chunk') {
        res.write(`data: ${JSON.stringify({ data: msg.data })}\n\n`);
        return;
      }
      if (msg.type === 'log.end') {
        res.write(`event: end\ndata: ${JSON.stringify({ error: msg.error })}\n\n`);
        res.end();
        cleanup();
      }
    });

    const sent = sendToAgent(app.server_id, {
      type: 'job',
      id: streamId,
      action: 'app.logs.stream',
      payload: { appId: app.id, streamId, tail },
    });
    const heartbeat = setInterval(() => { if (!res.writableEnded && !res.destroyed) res.write(':heartbeat\n\n'); }, 20000);
    if (!sent) {
      // The agent dropped between the isAgentConnected check and the send —
      // end the response instead of hanging on heartbeats forever.
      clearInterval(heartbeat);
      res.write(`event: logerror\ndata: ${JSON.stringify({ message: 'Agent is offline' })}\n\n`);
      res.write(`event: end\ndata: ${JSON.stringify({ error: 'Agent is offline' })}\n\n`);
      res.end();
      cleanup();
      return;
    }

    req.on('close', () => { clearInterval(heartbeat); cleanup(); });
    req.on('aborted', () => { clearInterval(heartbeat); cleanup(); });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to stream logs' });
  }
});

router.post('/apps/:id/deployments/:deploymentId/rollback', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const deployment = await rollbackDeployment({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      deploymentId: req.params.deploymentId,
    });
    res.status(202).json({ deployment });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to roll back' });
  }
});

router.patch('/apps/:id/limits', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const cpus = req.body?.cpus !== undefined ? Number(req.body.cpus) : undefined;
    const memoryMb = req.body?.memoryMb !== undefined ? Number(req.body.memoryMb) : undefined;
    const deployment = await setResourceLimits({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      resources: { cpus, memoryMb },
      redeploy: Boolean(req.body?.redeploy),
    });
    res.json({ ok: true, deployment });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update resource limits' });
  }
});

router.patch('/apps/:id/restart-policy', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const deployment = await setRestartPolicy({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      restartPolicy: String(req.body?.restartPolicy || ''),
      redeploy: Boolean(req.body?.redeploy),
    });
    res.json({ ok: true, deployment });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update restart policy' });
  }
});

export default router;
