import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import {
  PlatformAppError,
  createCron,
  deleteCron,
  listCrons,
  updateCron,
} from '../../services/platformAppService.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/apps/:id/crons', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const crons = await listCrons(req.params.id, organizationId);
    res.json({ crons });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list scheduled tasks' });
  }
});

router.post('/apps/:id/crons', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const cron = await createCron({
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      label: String(req.body?.label || ''),
      schedule: String(req.body?.schedule || ''),
      command: String(req.body?.command || ''),
      service: req.body?.service,
    });
    res.status(201).json({ cron });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to create scheduled task' });
  }
});

router.patch('/apps/:id/crons/:cronId', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const cron = await updateCron({
      cronId: req.params.cronId,
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
      patch: req.body || {},
    });
    res.json({ cron });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update scheduled task' });
  }
});

router.delete('/apps/:id/crons/:cronId', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    await deleteCron({
      cronId: req.params.cronId,
      appId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
    });
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to delete scheduled task' });
  }
});

export default router;
