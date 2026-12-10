import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import {
  PlatformStoreError,
  installComposeTemplate,
  listStoreTemplates,
} from '../../services/platformStoreService.js';
import { omitEnvEnc } from '../../services/platformAppService.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/store', requirePlatformPermission('platform_view'), async (_req: Request, res: Response) => {
  try {
    const templates = await listStoreTemplates();
    res.json({ templates });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load store' });
  }
});

router.get('/store/:id', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT id, slug, version, name, category, icon, icon_url, description, env_schema, min_ram_mb, ports,
              featured, install_type, web_service, web_port, extra_ports, docs_url, tags, claims_web_ports, admin_path
       FROM platform_templates WHERE id = $1 AND is_active = true AND install_type = 'compose'`,
      [req.params.id],
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Template not found' });
    res.json({ template: result.rows[0] });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load template' });
  }
});

router.post('/store/:id/install', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const serverId = String(req.body?.serverId || '');
    const slug = String(req.body?.slug || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const env = (req.body?.env && typeof req.body.env === 'object') ? req.body.env : {};
    if (!serverId || !slug || !name) {
      return res.status(400).json({ error: 'serverId, slug, and name are required' });
    }
    const result = await installComposeTemplate({
      organizationId: user.organizationId!,
      userId: user.id,
      serverId,
      templateId: req.params.id,
      name,
      slug,
      env,
    });
    res.status(201).json({ ...result, app: omitEnvEnc(result.app) });
  } catch (error) {
    if (error instanceof PlatformStoreError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to install template' });
  }
});

export default router;
