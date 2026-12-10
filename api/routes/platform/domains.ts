import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import {
  PlatformAppError,
  addCustomDomain,
  deleteCustomDomain,
  getAppForViewer,
  setDomainOptions,
  setPrimaryDomain,
  verifyCustomDomain,
} from '../../services/platformAppService.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/apps/:id/domains', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    // Authorize the app (admins may view cross-org), then list its domains.
    await getAppForViewer(req.params.id, user);
    const result = await query(
      `SELECT id, app_id, hostname, kind, is_primary, ssl_status, dns_status,
              dns_check_count, dns_last_checked_at,
              basic_auth_user, (basic_auth_hash IS NOT NULL) AS basic_auth_enabled,
              www_redirect, created_at, updated_at
       FROM platform_app_domains WHERE app_id = $1 ORDER BY kind ASC, hostname ASC`,
      [req.params.id],
    );
    res.json({ domains: result.rows });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list domains' });
  }
});

router.post('/apps/:id/domains', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const domain = await addCustomDomain({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      hostname: String(req.body?.hostname || ''),
    });
    res.status(201).json({ domain });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to add domain' });
  }
});

router.post('/domains/:id/verify', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const result = await verifyCustomDomain(req.params.id, organizationId);
    res.json(result);
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to verify domain' });
  }
});

router.post('/domains/:id/primary', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    await setPrimaryDomain(req.params.id, organizationId);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to set primary domain' });
  }
});

router.patch('/domains/:id/options', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const body = req.body || {};
    await setDomainOptions({
      domainId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      basicAuthUser: body.basicAuthUser === undefined ? undefined : (body.basicAuthUser || null),
      basicAuthPassword: body.basicAuthPassword ? String(body.basicAuthPassword) : undefined,
      wwwRedirect: body.wwwRedirect === undefined ? undefined : Boolean(body.wwwRedirect),
    });
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update domain options' });
  }
});

router.delete('/domains/:id', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    await deleteCustomDomain(req.params.id, organizationId);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to delete domain' });
  }
});

export default router;
