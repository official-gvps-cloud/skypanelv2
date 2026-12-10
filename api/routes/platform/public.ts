import express, { type Request, type Response } from 'express';
import { PlatformToggleService } from '../../services/platformToggle.js';

const router = express.Router();

router.get('/status', async (_req: Request, res: Response) => {
  try {
    const enabled = await PlatformToggleService.isEffectivelyEnabled();
    res.json({ enabled });
  } catch (error) {
    console.error('Failed to get App Platform status:', error);
    res.status(500).json({ error: 'Failed to get App Platform status' });
  }
});

export default router;
