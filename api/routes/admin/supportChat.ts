import express, { type Request, type Response } from 'express';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';
import { SupportChatToggleService } from '../../services/supportChatToggle.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';

const router = express.Router();

router.use(authenticateToken, requireAdmin);

/**
 * GET /api/admin/support-chat/status
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const status = await SupportChatToggleService.getStatus();
    res.json(status);
  } catch (error: any) {
    console.error('Failed to get support chat integration status:', error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to get support chat status' });
  }
});

/**
 * PATCH /api/admin/support-chat/status
 */
router.patch('/status', async (req: Request, res: Response) => {
  const { enabled } = req.body;
  const userId = (req as any).user?.id;

  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be a boolean' });
  }

  try {
    await SupportChatToggleService.setRuntimeEnabled(enabled, userId);
    const status = await SupportChatToggleService.getStatus();
    res.json(status);
  } catch (error: any) {
    console.error('Failed to update support chat status:', error);
    sendSafeErrorResponse(res, error, 400, { fallbackMessage: 'Failed to update support chat status' });
  }
});

export default router;
