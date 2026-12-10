/**
 * Admin tax rule CRUD. Mounted at `/api/admin/tax-rules`.
 */
import { Router, type Response } from 'express';
import { body, param, validationResult } from 'express-validator';
import { authenticateToken, requireAdmin, type AuthenticatedRequest } from '../../middleware/auth.js';
import { logActivity } from '../../services/activityLogger.js';
import {
  OrderPricingError,
  createTaxRule,
  deleteTaxRule,
  getTaxRuleById,
  listTaxRules,
  updateTaxRule,
} from '../../services/orderPricingService.js';
import {
  getCheckoutAdjustmentSystemStatus,
  setCheckoutAdjustmentSystemEnabled,
} from '../../services/checkoutAdjustmentsToggle.js';

const router = Router();
router.use(authenticateToken, requireAdmin);

const taxValidators = [
  body('name').isString().trim().isLength({ min: 1, max: 120 }),
  body('country').isString().trim().isLength({ min: 1, max: 8 }),
  body('region').optional({ nullable: true }).isString().isLength({ max: 64 }),
  body('rate').isFloat({ min: 0, max: 100 }),
  body('enabled').optional().isBoolean({ loose: true }),
  body('priority').optional().isInt(),
];

const taxUpdateValidators = [
  body('name').optional().isString().trim().isLength({ min: 1, max: 120 }),
  body('country').optional().isString().trim().isLength({ min: 1, max: 8 }),
  body('region').optional({ nullable: true }).isString().isLength({ max: 64 }),
  body('rate').optional().isFloat({ min: 0, max: 100 }),
  body('enabled').optional().isBoolean({ loose: true }),
  body('priority').optional().isInt(),
];

function sendPricingError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof OrderPricingError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

router.get('/', async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const taxRules = await listTaxRules();
    res.json({ success: true, taxRules });
  } catch (error) {
    sendPricingError(res, error, 'Failed to list tax rules');
  }
});

router.get('/system', async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const status = await getCheckoutAdjustmentSystemStatus('tax');
    res.json({ success: true, ...status });
  } catch (error) {
    sendPricingError(res, error, 'Failed to load tax system status');
  }
});

router.patch(
  '/system',
  [body('enabled').isBoolean({ loose: true })],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        error: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    try {
      const status = await setCheckoutAdjustmentSystemEnabled(
        'tax',
        req.body.enabled === true || req.body.enabled === 'true',
        req.user!.id,
      );
      res.json({ success: true, ...status });
    } catch (error) {
      sendPricingError(res, error, 'Failed to update tax system');
    }
  },
);

router.get(
  '/:id',
  [param('id').isUUID()],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        error: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    try {
      const taxRule = await getTaxRuleById(req.params.id);
      if (!taxRule) {
        res.status(404).json({ error: 'Tax rule not found' });
        return;
      }
      res.json({ success: true, taxRule });
    } catch (error) {
      sendPricingError(res, error, 'Failed to fetch tax rule');
    }
  },
);

router.post('/', taxValidators, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      error: 'Validation failed',
      errors: errors.array(),
      code: 'VALIDATION_ERROR',
      timestamp: new Date().toISOString(),
    });
    return;
  }
  try {
    const taxRule = await createTaxRule({
      name: req.body.name,
      country: req.body.country,
      region: req.body.region ?? null,
      rate: Number(req.body.rate),
      enabled: req.body.enabled !== false,
      priority: req.body.priority ?? 0,
    });
    try {
      await logActivity({
        userId: req.user!.id,
        organizationId: req.user!.organizationId || null,
        eventType: 'tax_rule.created',
        entityType: 'tax_rule',
        entityId: taxRule.id,
        message: `Created tax rule ${taxRule.name} (${taxRule.country} ${taxRule.rate}%)`,
        status: 'success',
        metadata: { country: taxRule.country, region: taxRule.region, rate: taxRule.rate },
      }, req as any);
    } catch (logError) {
      console.warn('Failed to log tax rule create:', logError);
    }
    res.status(201).json({ success: true, taxRule });
  } catch (error) {
    sendPricingError(res, error, 'Failed to create tax rule');
  }
});

router.patch(
  '/:id/enabled',
  [param('id').isUUID(), body('enabled').isBoolean({ loose: true })],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        error: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    try {
      const taxRule = await updateTaxRule(req.params.id, {
        enabled: req.body.enabled === true || req.body.enabled === 'true',
      });
      res.json({ success: true, taxRule });
    } catch (error) {
      sendPricingError(res, error, 'Failed to update tax rule');
    }
  },
);

router.put(
  '/:id',
  [param('id').isUUID(), ...taxUpdateValidators],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        error: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    try {
      const taxRule = await updateTaxRule(req.params.id, {
        name: req.body.name,
        country: req.body.country,
        region: req.body.region,
        rate: req.body.rate != null ? Number(req.body.rate) : undefined,
        enabled: req.body.enabled,
        priority: req.body.priority,
      });
      try {
        await logActivity({
          userId: req.user!.id,
          organizationId: req.user!.organizationId || null,
          eventType: 'tax_rule.updated',
          entityType: 'tax_rule',
          entityId: taxRule.id,
          message: `Updated tax rule ${taxRule.name}`,
          status: 'success',
        }, req as any);
      } catch (logError) {
        console.warn('Failed to log tax rule update:', logError);
      }
      res.json({ success: true, taxRule });
    } catch (error) {
      sendPricingError(res, error, 'Failed to update tax rule');
    }
  },
);

router.delete(
  '/:id',
  [param('id').isUUID()],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const existing = await getTaxRuleById(req.params.id);
      const deleted = await deleteTaxRule(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Tax rule not found' });
        return;
      }
      try {
        await logActivity({
          userId: req.user!.id,
          organizationId: req.user!.organizationId || null,
          eventType: 'tax_rule.deleted',
          entityType: 'tax_rule',
          entityId: req.params.id,
          message: `Deleted tax rule ${existing?.name || req.params.id}`,
          status: 'success',
        }, req as any);
      } catch (logError) {
        console.warn('Failed to log tax rule delete:', logError);
      }
      res.json({ success: true });
    } catch (error) {
      sendPricingError(res, error, 'Failed to delete tax rule');
    }
  },
);

export default router;
