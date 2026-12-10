import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import { PlatformBillingPaymentError } from '../../services/platformBillingService.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/billing/cycles', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const { query } = await import('../../lib/database.js');
    const result = await query(
      `SELECT * FROM platform_billing_cycles WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [organizationId],
    );
    res.json({ cycles: result.rows });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load billing cycles' });
  }
});

export { PlatformBillingPaymentError };
export default router;
