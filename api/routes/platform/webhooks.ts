import express, { type Request, type Response } from 'express';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { tokensMatch } from '../../lib/platformTokens.js';
import { enqueueDeploy, PlatformAppError } from '../../services/platformAppService.js';
import { platformDeployWebhookRateLimiter } from '../../middleware/rateLimiting.js';

const router = express.Router();

/**
 * Public, token-authenticated deploy webhook.
 *
 * POST /api/platform/deploy/:appId with a per-app secret token in the
 * `Authorization: Bearer <token>` or `X-Deploy-Token` header queues a redeploy
 * through the standard enqueueDeploy pipeline. No session or API-key auth.
 *
 * Auth failures return 404 (not 401) so the endpoint does not leak which app
 * IDs exist. The token is stored SHA-256 hashed and compared with
 * timingSafeEqual; plaintext is never persisted.
 */
router.post('/deploy/:appId', platformDeployWebhookRateLimiter, async (req: Request, res: Response) => {
  try {
    const authHeader = req.header('authorization') || '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerToken = (req.header('x-deploy-token') || '').trim();
    const token = bearer || headerToken;
    if (!token) {
      return res.status(404).json({ error: 'not found' });
    }

    const app = (await query(
      `SELECT a.id, a.organization_id, a.created_by, a.status, a.deploy_webhook_token_hash
       FROM platform_apps a
       WHERE a.id = $1 AND a.status <> 'deleted'`,
      [req.params.appId],
    )).rows[0];
    if (!app || !tokensMatch(token, app.deploy_webhook_token_hash)) {
      return res.status(404).json({ error: 'not found' });
    }

    const deployment = await enqueueDeploy({
      appId: app.id,
      organizationId: app.organization_id,
      userId: app.created_by || app.organization_id,
      source: 'webhook',
      gitSha: typeof req.body?.gitSha === 'string' && req.body.gitSha ? req.body.gitSha : undefined,
    });
    await query(
      `UPDATE platform_apps SET deploy_webhook_last_used_at = now() WHERE id = $1`,
      [app.id],
    );
    res.status(202).json({ ok: true, deployment: { id: deployment.id, status: deployment.status } });
  } catch (error) {
    if (error instanceof PlatformAppError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Deploy webhook failed' });
  }
});

export default router;
