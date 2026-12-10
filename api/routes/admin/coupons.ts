/**
 * Admin coupon CRUD. Mounted at `/api/admin/coupons`.
 */
import { Router, type Response } from 'express';
import { body, param, validationResult } from 'express-validator';
import { authenticateToken, requireAdmin, type AuthenticatedRequest } from '../../middleware/auth.js';
import { logActivity } from '../../services/activityLogger.js';
import {
  OrderPricingError,
  createCoupon,
  deleteCoupon,
  getCouponById,
  listCoupons,
  updateCoupon,
} from '../../services/orderPricingService.js';
import {
  getCheckoutAdjustmentSystemStatus,
  setCheckoutAdjustmentSystemEnabled,
} from '../../services/checkoutAdjustmentsToggle.js';

const router = Router();
router.use(authenticateToken, requireAdmin);

const couponValidators = [
  body('code').isString().trim().isLength({ min: 2, max: 64 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  body('discountType').isIn(['percent', 'fixed']),
  body('discountValue').isFloat({ gt: 0 }),
  body('validFrom').optional({ values: 'falsy' }).isISO8601(),
  body('validUntil').optional({ values: 'falsy' }).isISO8601(),
  body('maxUses').optional({ nullable: true }).isInt({ min: 1 }),
  body('maxUsesPerOrg').optional({ nullable: true }).isInt({ min: 1 }),
  body('minSubtotal').optional({ nullable: true }).isFloat({ min: 0 }),
  body('appliesTo').optional().isIn(['all', 'wallet', 'vps', 'hosting', 'platform']),
  body('enabled').optional().isBoolean({ loose: true }),
];

const couponUpdateValidators = [
  body('code').optional().isString().trim().isLength({ min: 2, max: 64 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  body('discountType').optional().isIn(['percent', 'fixed']),
  body('discountValue').optional().isFloat({ gt: 0 }),
  body('validFrom').optional({ values: 'falsy' }).isISO8601(),
  body('validUntil').optional({ values: 'falsy' }).isISO8601(),
  body('maxUses').optional({ nullable: true }).isInt({ min: 1 }),
  body('maxUsesPerOrg').optional({ nullable: true }).isInt({ min: 1 }),
  body('minSubtotal').optional({ nullable: true }).isFloat({ min: 0 }),
  body('appliesTo').optional().isIn(['all', 'wallet', 'vps', 'hosting', 'platform']),
  body('enabled').optional().isBoolean({ loose: true }),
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
    const coupons = await listCoupons();
    res.json({ success: true, coupons });
  } catch (error) {
    sendPricingError(res, error, 'Failed to list coupons');
  }
});

router.get('/system', async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const status = await getCheckoutAdjustmentSystemStatus('coupons');
    res.json({ success: true, ...status });
  } catch (error) {
    sendPricingError(res, error, 'Failed to load coupon system status');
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
        'coupons',
        req.body.enabled === true || req.body.enabled === 'true',
        req.user!.id,
      );
      res.json({ success: true, ...status });
    } catch (error) {
      sendPricingError(res, error, 'Failed to update coupon system');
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
      const coupon = await getCouponById(req.params.id);
      if (!coupon) {
        res.status(404).json({ error: 'Coupon not found' });
        return;
      }
      res.json({ success: true, coupon });
    } catch (error) {
      sendPricingError(res, error, 'Failed to fetch coupon');
    }
  },
);

router.post('/', couponValidators, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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
    const coupon = await createCoupon({
      code: req.body.code,
      description: req.body.description ?? null,
      discountType: req.body.discountType,
      discountValue: Number(req.body.discountValue),
      validFrom: req.body.validFrom || null,
      validUntil: req.body.validUntil || null,
      maxUses: req.body.maxUses ?? null,
      maxUsesPerOrg: req.body.maxUsesPerOrg ?? null,
      minSubtotal: req.body.minSubtotal ?? null,
      appliesTo: req.body.appliesTo || 'all',
      enabled: req.body.enabled !== false,
      createdBy: req.user!.id,
    });
    try {
      await logActivity({
        userId: req.user!.id,
        organizationId: req.user!.organizationId || null,
        eventType: 'coupon.created',
        entityType: 'coupon',
        entityId: coupon.id,
        message: `Created coupon ${coupon.code}`,
        status: 'success',
        metadata: { discountType: coupon.discountType, discountValue: coupon.discountValue },
      }, req as any);
    } catch (logError) {
      console.warn('Failed to log coupon create:', logError);
    }
    res.status(201).json({ success: true, coupon });
  } catch (error) {
    sendPricingError(res, error, 'Failed to create coupon');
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
      const coupon = await updateCoupon(req.params.id, {
        enabled: req.body.enabled === true || req.body.enabled === 'true',
      });
      res.json({ success: true, coupon });
    } catch (error) {
      sendPricingError(res, error, 'Failed to update coupon');
    }
  },
);

router.put(
  '/:id',
  [param('id').isUUID(), ...couponUpdateValidators],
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
      const coupon = await updateCoupon(req.params.id, {
        code: req.body.code,
        description: req.body.description,
        discountType: req.body.discountType,
        discountValue: req.body.discountValue != null ? Number(req.body.discountValue) : undefined,
        validFrom: req.body.validFrom,
        validUntil: req.body.validUntil,
        maxUses: req.body.maxUses,
        maxUsesPerOrg: req.body.maxUsesPerOrg,
        minSubtotal: req.body.minSubtotal,
        appliesTo: req.body.appliesTo,
        enabled: req.body.enabled,
      });
      try {
        await logActivity({
          userId: req.user!.id,
          organizationId: req.user!.organizationId || null,
          eventType: 'coupon.updated',
          entityType: 'coupon',
          entityId: coupon.id,
          message: `Updated coupon ${coupon.code}`,
          status: 'success',
        }, req as any);
      } catch (logError) {
        console.warn('Failed to log coupon update:', logError);
      }
      res.json({ success: true, coupon });
    } catch (error) {
      sendPricingError(res, error, 'Failed to update coupon');
    }
  },
);

router.delete(
  '/:id',
  [param('id').isUUID()],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const existing = await getCouponById(req.params.id);
      const deleted = await deleteCoupon(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Coupon not found' });
        return;
      }
      try {
        await logActivity({
          userId: req.user!.id,
          organizationId: req.user!.organizationId || null,
          eventType: 'coupon.deleted',
          entityType: 'coupon',
          entityId: req.params.id,
          message: `Deleted coupon ${existing?.code || req.params.id}`,
          status: 'success',
        }, req as any);
      } catch (logError) {
        console.warn('Failed to log coupon delete:', logError);
      }
      res.json({ success: true });
    } catch (error) {
      sendPricingError(res, error, 'Failed to delete coupon');
    }
  },
);

export default router;
