import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import {
  githubAppStatus,
  getInstallationForOrg,
  installUrl,
  listInstallationRepos,
  saveInstallation,
  deleteInstallationForOrg,
  deleteInstallationByGithubId,
  verifyGithubWebhookSignature,
  createGithubInstallIntent,
  bindGithubInstallationFromCallback,
  recordPendingGithubInstallation,
  GithubInstallStateError,
  listRepoBranches,
} from '../../services/platformGithubService.js';
import { query } from '../../lib/database.js';
import { enqueueDeploy } from '../../services/platformAppService.js';
import { logActivity } from '../../services/activityLogger.js';

const router = express.Router();

router.post('/github/webhook', async (req: Request, res: Response) => {
  const raw = (req as Request & { rawBody?: Buffer }).rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const sig = req.header('x-hub-signature-256') || req.header('X-Hub-Signature-256');
  if (!(await verifyGithubWebhookSignature(raw, sig || undefined))) {
    return res.status(401).json({ error: 'invalid signature' });
  }
  const event = req.header('x-github-event') || '';
  const body = req.body || {};
  if (event === 'installation') {
    const installationId = Number(body.installation?.id);
    const login = body.installation?.account?.login ? String(body.installation.account.login) : null;
    if (installationId && body.action === 'created') {
      await recordPendingGithubInstallation(installationId, login);
      const existing = (await query(
        `SELECT organization_id FROM platform_github_installations WHERE installation_id = $1`,
        [installationId],
      )).rows[0];
      if (existing && login) {
        await saveInstallation(existing.organization_id, installationId, login);
      }
      return res.json({ ok: true });
    }
    if (installationId && (body.action === 'deleted' || body.action === 'suspend')) {
      await deleteInstallationByGithubId(installationId);
      return res.json({ ok: true });
    }
    return res.json({ ok: true });
  }
  if (event === 'push') {
    const cloneUrl = body.repository?.clone_url;
    const fullName = body.repository?.full_name;
    const ref = String(body.ref || '');
    const sha = body.after;
    const defaultBranch = body.repository?.default_branch || 'main';
    const branch = ref.replace(/^refs\/heads\//, '');
    if (!cloneUrl && !fullName) return res.json({ ok: true });
    const httpsUrl = fullName ? `https://github.com/${fullName}.git` : '';
    const sshUrl = fullName ? `git@github.com:${fullName}.git` : '';
    const hookInstallationId = Number(body.installation?.id);
    if (!hookInstallationId) return res.json({ ok: true });
    const apps = await query(
      `SELECT a.id, a.organization_id, a.git_branch, a.created_by
       FROM platform_apps a
       JOIN platform_github_installations gi
         ON gi.organization_id = a.organization_id AND gi.installation_id = $4
       WHERE a.kind = 'git' AND a.status <> 'deleted'
         AND (a.git_repo = $1 OR a.git_repo = $2 OR a.git_repo = $3)`,
      [cloneUrl || '', httpsUrl, sshUrl, hookInstallationId],
    );
    for (const app of apps.rows) {
      const appBranch = app.git_branch || defaultBranch;
      if (branch && branch !== appBranch) continue;
      try {
        await enqueueDeploy({
          appId: app.id,
          organizationId: app.organization_id,
          userId: app.created_by || app.organization_id,
          source: 'push',
          gitSha: sha,
        });
      } catch (err) {
        console.warn('GitHub auto-deploy failed:', (err as Error).message);
      }
    }
  }
  res.json({ ok: true });
});

router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/github/status', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const installation = await getInstallationForOrg(organizationId);
    res.json({ ...await githubAppStatus(), installation });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load GitHub status' });
  }
});

router.get('/github/install-url', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : '';
    const state = await createGithubInstallIntent({
      organizationId,
      userId: user.id,
      returnTo,
    });
    res.json({ url: await installUrl(state) });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'GitHub App is not configured' });
  }
});

router.get('/github/callback', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const installationId = Number(req.query.installation_id);
    if (!installationId) return res.status(400).json({ error: 'installation_id required' });
    const bound = await bindGithubInstallationFromCallback({
      state: String(req.query.state || ''),
      organizationId,
      installationId,
    });
    const accountLogin = bound.accountLogin;
    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.github.connected',
      entityType: 'platform_github_installation',
      entityId: String(installationId),
      message: accountLogin ? `GitHub App connected as ${accountLogin}` : 'GitHub App connected',
      status: 'success',
      metadata: { installationId, accountLogin },
    });
    res.json({
      ok: true,
      installationId,
      accountLogin,
      returnTo: bound.returnTo,
    });
  } catch (error) {
    if (error instanceof GithubInstallStateError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to save GitHub installation' });
  }
});

router.delete('/github', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    await deleteInstallationForOrg(organizationId);
    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.github.disconnected',
      entityType: 'platform_github_installation',
      entityId: organizationId,
      message: 'GitHub App disconnected',
      status: 'info',
    });
    res.json({ ok: true });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to disconnect GitHub' });
  }
});

router.get('/github/repos', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const repos = await listInstallationRepos(organizationId);
    res.json({ repos });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list repositories' });
  }
});

router.get('/github/branches', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const repo = typeof req.query.repo === 'string' ? req.query.repo : '';
    if (!repo) return res.status(400).json({ error: 'repo is required' });
    const branches = await listRepoBranches(organizationId, repo);
    res.json({ branches });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list branches' });
  }
});

export default router;
