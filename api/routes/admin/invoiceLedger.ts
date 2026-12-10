import express, { type Request, type Response } from 'express';
import { body, param, validationResult } from 'express-validator';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';
import { logActivity } from '../../services/activityLogger.js';
import { config } from '../../config/index.js';
import {
  InvoiceLedgerError,
  INVOICE_PAYMENT_METHODS,
  INVOICE_STATUSES,
  addLineItem,
  getInvoice,
  recordPayment,
  removeLineItem,
  updateInvoice,
  updateLineItem,
} from '../../services/invoiceLedgerService.js';

const router = express.Router();

router.use(authenticateToken, requireAdmin);

const validationFailed = (req: Request, res: Response): boolean => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({
    error: 'Validation failed',
    errors: errors.array(),
    code: 'VALIDATION_ERROR',
    timestamp: new Date().toISOString(),
  });
  return true;
};

const sendLedgerError = (res: Response, error: unknown, context: string): void => {
  if (error instanceof InvoiceLedgerError) {
    res.status(error.statusCode).json({
      error: error.message,
      code: error.code,
    });
    return;
  }
  console.error(`${context}:`, error);
  res.status(500).json({ error: 'Internal server error' });
};

const adminUserId = (req: Request): string => (req as Request & { user?: { id?: string } }).user?.id || '';

const invoiceIdRules = [
  param('id').isUUID().withMessage('Invoice ID must be a valid UUID'),
];

const itemIdRules = [
  param('itemId').isUUID().withMessage('Line item ID must be a valid UUID'),
];

const lineItemBodyRules = [
  body('description').isString().trim().notEmpty().withMessage('Description is required'),
  body('quantity').isFloat({ gt: 0 }).withMessage('Quantity must be greater than 0'),
  body('unitPrice').isFloat().withMessage('Unit price must be a number'),
  body('tax').optional().isFloat({ min: 0 }).withMessage('Tax cannot be negative'),
  body('discount').optional().isFloat({ min: 0 }).withMessage('Discount cannot be negative'),
];

/**
 * PUT /api/admin/billing/invoices/:id
 * Update due date, tax rate, header discount, status, or notes.
 * Does not touch wallets.
 */
router.put(
  '/invoices/:id',
  [
    ...invoiceIdRules,
    body('dueDate').optional({ nullable: true }).isISO8601().withMessage('dueDate must be an ISO date'),
    body('taxRate').optional().isFloat({ min: 0, max: 100 }).withMessage('taxRate must be 0-100'),
    body('discountAmount').optional().isFloat({ min: 0 }).withMessage('discountAmount cannot be negative'),
    body('status').optional().isIn([...INVOICE_STATUSES]).withMessage('Invalid status'),
    body('notes').optional({ nullable: true }).isString(),
  ],
  async (req: Request, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const existing = await getInvoice(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }

      const dueDate =
        req.body.dueDate === undefined
          ? undefined
          : req.body.dueDate === null || req.body.dueDate === ''
            ? null
            : new Date(req.body.dueDate);

      const invoice = await updateInvoice(existing.id, existing.organizationId, {
        dueDate,
        taxRate: req.body.taxRate !== undefined ? Number(req.body.taxRate) : undefined,
        discountAmount:
          req.body.discountAmount !== undefined ? Number(req.body.discountAmount) : undefined,
        status: req.body.status,
        notes: req.body.notes !== undefined ? req.body.notes : undefined,
      });

      await logActivity(
        {
          userId: adminUserId(req),
          organizationId: invoice.organizationId,
          eventType: 'invoice.updated',
          entityType: 'invoice',
          entityId: invoice.id,
          message: `Updated invoice ${invoice.invoiceNumber} (${config.COMPANY_NAME} AR ledger)`,
          status: 'success',
          metadata: {
            taxRate: invoice.taxRate,
            discountAmount: invoice.discountAmount,
            dueDate: invoice.dueDate,
            status: invoice.status,
          },
        },
        req,
      );

      res.json({ success: true, invoice });
    } catch (error) {
      sendLedgerError(res, error, 'Update invoice');
    }
  },
);

/**
 * POST /api/admin/billing/invoices/:id/line-items
 */
router.post(
  '/invoices/:id/line-items',
  [...invoiceIdRules, ...lineItemBodyRules],
  async (req: Request, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const existing = await getInvoice(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }

      const invoice = await addLineItem(existing.id, existing.organizationId, {
        description: req.body.description,
        quantity: Number(req.body.quantity),
        unitPrice: Number(req.body.unitPrice),
        tax: req.body.tax !== undefined ? Number(req.body.tax) : 0,
        discount: req.body.discount !== undefined ? Number(req.body.discount) : 0,
      });

      await logActivity(
        {
          userId: adminUserId(req),
          organizationId: invoice.organizationId,
          eventType: 'invoice.line_item_added',
          entityType: 'invoice',
          entityId: invoice.id,
          message: `Added line item to invoice ${invoice.invoiceNumber}`,
          status: 'success',
          metadata: { description: req.body.description },
        },
        req,
      );

      res.status(201).json({ success: true, invoice });
    } catch (error) {
      sendLedgerError(res, error, 'Add invoice line item');
    }
  },
);

/**
 * PUT /api/admin/billing/invoices/:id/line-items/:itemId
 */
router.put(
  '/invoices/:id/line-items/:itemId',
  [...invoiceIdRules, ...itemIdRules, ...lineItemBodyRules],
  async (req: Request, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const existing = await getInvoice(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }

      const invoice = await updateLineItem(
        existing.id,
        existing.organizationId,
        req.params.itemId,
        {
          description: req.body.description,
          quantity: Number(req.body.quantity),
          unitPrice: Number(req.body.unitPrice),
          tax: req.body.tax !== undefined ? Number(req.body.tax) : 0,
          discount: req.body.discount !== undefined ? Number(req.body.discount) : 0,
        },
      );

      await logActivity(
        {
          userId: adminUserId(req),
          organizationId: invoice.organizationId,
          eventType: 'invoice.line_item_updated',
          entityType: 'invoice',
          entityId: invoice.id,
          message: `Updated line item on invoice ${invoice.invoiceNumber}`,
          status: 'success',
          metadata: { lineItemId: req.params.itemId },
        },
        req,
      );

      res.json({ success: true, invoice });
    } catch (error) {
      sendLedgerError(res, error, 'Update invoice line item');
    }
  },
);

/**
 * DELETE /api/admin/billing/invoices/:id/line-items/:itemId
 */
router.delete(
  '/invoices/:id/line-items/:itemId',
  [...invoiceIdRules, ...itemIdRules],
  async (req: Request, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const existing = await getInvoice(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }

      const invoice = await removeLineItem(
        existing.id,
        existing.organizationId,
        req.params.itemId,
      );

      await logActivity(
        {
          userId: adminUserId(req),
          organizationId: invoice.organizationId,
          eventType: 'invoice.line_item_removed',
          entityType: 'invoice',
          entityId: invoice.id,
          message: `Removed line item from invoice ${invoice.invoiceNumber}`,
          status: 'success',
          metadata: { lineItemId: req.params.itemId },
        },
        req,
      );

      res.json({ success: true, invoice });
    } catch (error) {
      sendLedgerError(res, error, 'Remove invoice line item');
    }
  },
);

/**
 * GET /api/admin/billing/invoices/:id/payments
 */
router.get(
  '/invoices/:id/payments',
  invoiceIdRules,
  async (req: Request, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const invoice = await getInvoice(req.params.id);
      if (!invoice) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }
      res.json({ success: true, payments: invoice.payments });
    } catch (error) {
      sendLedgerError(res, error, 'List invoice payments');
    }
  },
);

/**
 * POST /api/admin/billing/invoices/:id/payments
 * Records AR payment history. Does not debit or credit the org wallet.
 */
router.post(
  '/invoices/:id/payments',
  [
    ...invoiceIdRules,
    body('amount').isFloat({ gt: 0 }).withMessage('Amount must be greater than 0'),
    body('method').isIn([...INVOICE_PAYMENT_METHODS]).withMessage('Invalid payment method'),
    body('reference').optional({ nullable: true }).isString(),
    body('notes').optional({ nullable: true }).isString(),
    body('paymentTransactionId').optional({ nullable: true }).isUUID(),
    body('paidAt').optional().isISO8601(),
  ],
  async (req: Request, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const existing = await getInvoice(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }

      const invoice = await recordPayment(existing.id, existing.organizationId, {
        amount: Number(req.body.amount),
        method: req.body.method,
        reference: req.body.reference ?? null,
        notes: req.body.notes ?? null,
        recordedBy: adminUserId(req) || null,
        paymentTransactionId: req.body.paymentTransactionId ?? null,
        paidAt: req.body.paidAt ? new Date(req.body.paidAt) : undefined,
      });

      await logActivity(
        {
          userId: adminUserId(req),
          organizationId: invoice.organizationId,
          eventType: 'invoice.payment_recorded',
          entityType: 'invoice',
          entityId: invoice.id,
          message: `Recorded ${req.body.method} payment on invoice ${invoice.invoiceNumber}`,
          status: 'success',
          metadata: {
            amount: Number(req.body.amount),
            method: req.body.method,
            walletUnchanged: true,
          },
        },
        req,
      );

      res.status(201).json({ success: true, invoice });
    } catch (error) {
      sendLedgerError(res, error, 'Record invoice payment');
    }
  },
);

export default router;
