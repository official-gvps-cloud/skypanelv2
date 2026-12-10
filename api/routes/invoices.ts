/**
 * Invoice Routes for SkyPanelV2
 * Handles invoice listing, viewing, and export
 */

import express, { Request, Response } from 'express';
import { body, param, query as queryValidator, validationResult } from 'express-validator';
import { authenticateToken, requireOrganization } from '../middleware/auth.js';
import { EgressBillingService } from '../services/egressBillingService.js';
import { InvoiceService, type InvoiceTypeFilter } from '../services/invoiceService.js';
import {
  createTransactionReceiptInvoice,
  findReceiptedTransactionIds,
  USAGE_STATEMENT_LOCK_KEY,
} from '../services/usageStatementService.js';
import { getWalletTransactions, type WalletTransaction } from '../services/walletService.js';
import { query, transaction as dbTransaction } from '../lib/database.js';
import { themeService, resolveThemePalette } from '../services/themeService.js';
import { config } from '../config/index.js';
import { RoleService } from '../services/roles.js';

const router = express.Router();

const resolveCompanyName = (): string => config.COMPANY_NAME;

const resolveCompanyLogo = (): string | undefined => config.COMPANY_LOGO_URL;

type AuthenticatedRequest = Request & {
  user: {
    id: string;
    organizationId: string;
    [key: string]: unknown;
  };
};

type BillingPermission = 'billing_view' | 'billing_manage';

const getBillingContext = async (
  req: Request,
  res: Response,
  permission: BillingPermission,
): Promise<{ userId: string; organizationId: string } | null> => {
  const { id: userId, organizationId } = (req as AuthenticatedRequest).user;
  const hasPermission = await RoleService.checkPermission(userId, organizationId, permission);

  if (!hasPermission) {
    res.status(403).json({ success: false, error: 'Insufficient permissions' });
    return null;
  }

  return { userId, organizationId };
};

/**
 * Earliest parseable timestamp among the given values, or the epoch when
 * none parse — used as the coverage-scan lower bound, since no invoice
 * created before a transaction exists can name it.
 */
const earliestDateOf = (values: Array<unknown>): Date => {
  let min = Number.POSITIVE_INFINITY;
  for (const value of values) {
    const time = value instanceof Date
      ? value.getTime()
      : typeof value === 'string'
        ? Date.parse(value)
        : typeof value === 'number'
          ? value
          : Number.NaN;
    if (Number.isFinite(time) && time < min) {
      min = time;
    }
  }
  return Number.isFinite(min) ? new Date(min) : new Date(0);
};

// Apply authentication middleware to all routes
router.use(authenticateToken);

/**
 * List invoices for the organization
 */
router.get(
  '/',
  [
    queryValidator('limit')
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage('Limit must be between 1 and 100'),
    queryValidator('offset')
      .optional()
      .isInt({ min: 0 })
      .withMessage('Offset must be a non-negative integer'),
    queryValidator('status')
      .optional()
      .isIn(['draft', 'issued', 'partial', 'paid', 'cancelled', 'overdue'])
      .withMessage('Status must be one of: draft, issued, partial, paid, cancelled, overdue'),
    queryValidator('type')
      .optional()
      .isIn(['daily', 'hosting', 'transaction', 'service', 'other'])
      .withMessage('Type must be one of: daily, hosting, transaction, service, other'),
  ],
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const billingContext = await getBillingContext(req, res, 'billing_view');
      if (!billingContext) return;
      const { organizationId } = billingContext;

      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const type = typeof req.query.type === 'string' ? req.query.type : undefined;

      const invoices = await InvoiceService.listInvoices(organizationId, limit, offset, {
        status,
        type: type as InvoiceTypeFilter | undefined,
      });

      res.json({
        success: true,
        invoices,
        pagination: {
          limit,
          offset,
          hasMore: invoices.length === limit,
        },
      });
    } catch (error) {
      console.error('List invoices error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

/**
 * Get invoice details and view as HTML
 */
router.get(
  '/:id',
  [
    param('id')
      .isUUID()
      .withMessage('Invoice ID must be a valid UUID'),
  ],
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const { id } = req.params;
      const billingContext = await getBillingContext(req, res, 'billing_view');
      if (!billingContext) return;
      const { organizationId } = billingContext;

      const invoice = await InvoiceService.getInvoice(id, organizationId);

      if (!invoice) {
        return res.status(404).json({
          success: false,
          error: 'Invoice not found',
        });
      }

      // Return JSON with invoice details
      res.json({
        success: true,
        invoice,
      });
    } catch (error) {
      console.error('Get invoice error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

/**
 * Download invoice as HTML file
 */
router.get(
  '/:id/download',
  [
    param('id')
      .isUUID()
      .withMessage('Invoice ID must be a valid UUID'),
  ],
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const { id } = req.params;
      const billingContext = await getBillingContext(req, res, 'billing_view');
      if (!billingContext) return;
      const { organizationId } = billingContext;

      const invoice = await InvoiceService.getInvoice(id, organizationId);

      if (!invoice) {
        return res.status(404).json({
          success: false,
          error: 'Invoice not found',
        });
      }

      const themeConfig = await themeService.getThemeConfig();
      const themePalette = resolveThemePalette(themeConfig);
      const pdfBuffer = await InvoiceService.generateInvoicePDF(invoice, undefined, themePalette);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="invoice-${invoice.invoiceNumber}.pdf"`
      );
      res.send(pdfBuffer);
    } catch (error) {
      console.error('Download invoice error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

/**
 * Create invoice from a single wallet transaction
 */
router.post(
  '/from-transaction/:transactionId',
  [
    param('transactionId')
      .isUUID()
      .withMessage('Transaction ID must be a valid UUID'),
  ],
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const billingContext = await getBillingContext(req, res, 'billing_manage');
      if (!billingContext) return;
      const { organizationId, userId } = billingContext;

      const transactionId = req.params.transactionId;

      // Fetch user data for invoice display
      let userName: string | undefined;
      let userEmail: string | undefined;
      try {
        const userResult = await query(
          'SELECT name, email FROM users WHERE id = $1',
          [userId]
        );
        if (userResult.rows.length > 0) {
          userName = userResult.rows[0].name || undefined;
          userEmail = userResult.rows[0].email || undefined;
        }
      } catch (error) {
        console.error('Failed to fetch user data for invoice:', error);
        // Continue with invoice generation without user data
      }

      // Shared recipe (also used by the PayRam credit hook): renders the
      // INV-TXN receipt and inserts it under the statement advisory lock with
      // the double-count coverage check.
      const receipt = await createTransactionReceiptInvoice(organizationId, transactionId, {
        userId,
        userName,
        userEmail,
      });

      if (receipt.ok === false) {
        if (receipt.reason === 'not_found') {
          return res.status(404).json({
            success: false,
            error: 'Transaction not found',
          });
        }
        return res.status(409).json({
          success: false,
          error: 'An invoice already covers this transaction',
          code: 'transaction_already_invoiced',
        });
      }

      return res.json({
        success: true,
        invoiceId: receipt.invoiceId,
        invoiceNumber: receipt.invoiceNumber,
      });
    } catch (error) {
      console.error('Create invoice from transaction error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

/**
 * Create invoice from payment transactions
 */
router.post(
  '/from-transactions',
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const billingContext = await getBillingContext(req, res, 'billing_manage');
      if (!billingContext) return;
      const { organizationId, userId } = billingContext;
      const invoiceNumber = `INV-${Date.now()}`;

      // Get recent transactions for this organization
      const transactions: WalletTransaction[] = await getWalletTransactions(
        organizationId,
        50,
        0
      );

      if (transactions.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No transactions found to create invoice',
        });
      }

      // Fetch user data for invoice display
      let userName: string | undefined;
      let userEmail: string | undefined;
      try {
        const userResult = await query(
          'SELECT name, email FROM users WHERE id = $1',
          [userId]
        );
        if (userResult.rows.length > 0) {
          userName = userResult.rows[0].name || undefined;
          userEmail = userResult.rows[0].email || undefined;
        }
      } catch (error) {
        console.error('Failed to fetch user data for invoice:', error);
        // Continue with invoice generation without user data
      }

      // Generate invoice data
      const invoiceData = InvoiceService.generateInvoiceFromTransactions(
        organizationId,
        transactions.map((tx) => ({
          description: tx.description,
          amount: tx.amount,
          currency: tx.currency || 'USD',
          createdAt: tx.createdAt,
        })),
        invoiceNumber,
        userId,
        userName,
        userEmail
      );

      if (transactions.length > 0) {
        invoiceData.walletBalanceBefore = transactions[transactions.length - 1].balanceBefore ?? null;
        invoiceData.walletBalanceAfter = transactions[0].balanceAfter ?? null;
      }

      // Generate HTML with organization theme
      const themeConfig = await themeService.getThemeConfig();
      const themePalette = resolveThemePalette(themeConfig);

      const htmlContent = await InvoiceService.generateInvoiceHTML(
        invoiceData,
        resolveCompanyName(),
        resolveCompanyLogo(),
        themePalette
      );

      // Names every transaction this receipt covers so the daily usage
      // statement pass never re-invoices the same debits.
      const coveredTransactionIds = transactions
        .map((tx) => tx.id)
        .filter((id): id is string => Boolean(id));

      // Store invoice. A transaction already named by a receipt or a daily
      // usage statement must not be invoiced again — that would double-count
      // the charge on the AR ledger. Same guard (and advisory lock) as the
      // /from-transaction handler above.
      const invoiceId: string | null = await dbTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [USAGE_STATEMENT_LOCK_KEY]);

        const receiptedIds = await findReceiptedTransactionIds(
          organizationId,
          transactions.map((tx) => ({ id: tx.id, createdAt: tx.createdAt })),
          earliestDateOf(transactions.map((tx) => tx.createdAt)),
          client
        );
        if (receiptedIds.size > 0) {
          return null;
        }

        return InvoiceService.createInvoice(
          organizationId,
          invoiceNumber,
          htmlContent,
          {
            ...invoiceData,
            coveredTransactionIds,
          } as unknown as Record<string, unknown>,
          invoiceData.total,
          invoiceData.currency || 'USD',
          client
        );
      });

      if (invoiceId === null) {
        return res.status(409).json({
          success: false,
          error: 'An invoice already covers one or more of these transactions',
          code: 'transaction_already_invoiced',
        });
      }

      res.json({
        success: true,
        invoiceId,
        invoiceNumber,
      });
    } catch (error) {
      console.error('Create invoice from transactions error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

/**
 * Create invoice from VPS billing cycles with itemized backup costs
 */
router.post(
  '/from-billing-cycles',
  [
    queryValidator('startDate')
      .optional()
      .isISO8601()
      .withMessage('Start date must be a valid ISO 8601 date'),
    queryValidator('endDate')
      .optional()
      .isISO8601()
      .withMessage('End date must be a valid ISO 8601 date'),
  ],
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const billingContext = await getBillingContext(req, res, 'billing_manage');
      if (!billingContext) return;
      const { organizationId, userId } = billingContext;
      const invoiceNumber = `INV-SVC-${Date.now()}`;

      const endDate = req.query.endDate
        ? new Date(req.query.endDate as string)
        : new Date();
      const startDate = req.query.startDate
        ? new Date(req.query.startDate as string)
        : new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);

      const [result, egressInvoiceItems] = await Promise.all([
        query(`
          SELECT
            bc.id,
            bc.vps_instance_id,
            bc.billing_period_start,
            bc.billing_period_end,
            bc.total_amount,
            bc.metadata,
            vi.label as vps_label
          FROM vps_billing_cycles bc
          JOIN vps_instances vi ON vi.id = bc.vps_instance_id
          WHERE bc.organization_id = $1
            AND bc.status = 'billed'
            AND bc.created_at >= $2
            AND bc.created_at <= $3
          ORDER BY bc.created_at DESC
        `, [organizationId, startDate, endDate]),
        EgressBillingService.listInvoiceItemsForPeriod(organizationId, startDate, endDate),
      ]);

      if (result.rows.length === 0 && egressInvoiceItems.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No VPS billing cycles or billed egress charges found for the specified period',
        });
      }

      const billingCycles = result.rows.map((row) => {
        const metadata = typeof row.metadata === 'string'
          ? JSON.parse(row.metadata)
          : row.metadata;

        return {
          vpsLabel: row.vps_label || 'Unknown VPS',
          billingPeriodStart: new Date(row.billing_period_start),
          billingPeriodEnd: new Date(row.billing_period_end),
          hoursCharged: metadata.hours_charged || 0,
          baseHourlyRate: metadata.base_hourly_rate || 0,
          backupHourlyRate: metadata.backup_hourly_rate || 0,
          backupFrequency: metadata.backup_frequency || 'none',
          totalAmount: parseFloat(row.total_amount),
        };
      });

      let userName: string | undefined;
      let userEmail: string | undefined;
      try {
        const userResult = await query(
          'SELECT name, email FROM users WHERE id = $1',
          [userId]
        );
        if (userResult.rows.length > 0) {
          userName = userResult.rows[0].name || undefined;
          userEmail = userResult.rows[0].email || undefined;
        }
      } catch (error) {
        console.error('Failed to fetch user data for invoice:', error);
      }

      let organizationName: string | undefined;
      try {
        const orgResult = await query(
          'SELECT name FROM organizations WHERE id = $1',
          [organizationId]
        );
        if (orgResult.rows.length > 0) {
          organizationName = orgResult.rows[0].name || undefined;
        }
      } catch (error) {
        console.error('Failed to fetch organization data for invoice:', error);
      }

      const invoiceData = InvoiceService.generateInvoiceFromBillingCycles(
        organizationId,
        billingCycles,
        invoiceNumber,
        'USD',
        userId,
        userName,
        userEmail,
        organizationName
      );

      const walletBalances = await InvoiceService.resolveWalletBalances(organizationId, {
        startDate,
        endDate,
      });
      invoiceData.walletBalanceBefore = walletBalances.walletBalanceBefore;
      invoiceData.walletBalanceAfter = walletBalances.walletBalanceAfter;

      if (egressInvoiceItems.length > 0) {
        const egressTotal = egressInvoiceItems.reduce(
          (sum, item) => sum + Number(item.amount || 0),
          0,
        );

        invoiceData.items.push(...egressInvoiceItems);
        invoiceData.subtotal = Number((invoiceData.subtotal + egressTotal).toFixed(6));
        invoiceData.total = Number((invoiceData.subtotal + invoiceData.tax).toFixed(6));
        invoiceData.title =
          billingCycles.length > 0
            ? 'VPS & Egress Billing Statement'
            : 'Egress Billing Statement';
        invoiceData.description =
          billingCycles.length > 0
            ? `${invoiceData.description}. Includes billed egress overage charges posted in the selected period.`
            : `Billed egress overage charges from ${startDate.toLocaleDateString()} to ${endDate.toLocaleDateString()}`;
      }

      const themeConfig = await themeService.getThemeConfig();
      const themePalette = resolveThemePalette(themeConfig);

      const htmlContent = await InvoiceService.generateInvoiceHTML(
        invoiceData,
        resolveCompanyName(),
        resolveCompanyLogo(),
        themePalette
      );

      // Collect the payment transactions this statement covers (VPS billing
      // cycles + billed egress overage) so the daily usage statement pass
      // never re-invoices the same debits. Mirrors the selection window above.
      const [vpsTxnResult, egressTxnResult] = await Promise.all([
        query(
          `SELECT bc.payment_transaction_id AS txn_id, pt.created_at AS txn_created_at
           FROM vps_billing_cycles bc
           JOIN payment_transactions pt ON pt.id = bc.payment_transaction_id
           WHERE bc.organization_id = $1
             AND bc.status = $4
             AND bc.created_at >= $2
             AND bc.created_at <= $3
             AND bc.payment_transaction_id IS NOT NULL`,
          [organizationId, startDate, endDate, 'billed']
        ),
        egressInvoiceItems.length > 0
          ? query(
              `SELECT c.billed_transaction_id AS txn_id, pt.created_at AS txn_created_at
               FROM organization_egress_billing_cycles c
               JOIN payment_transactions pt ON pt.id = c.billed_transaction_id
               WHERE c.organization_id = $1
                 AND c.status = $4
                 AND pt.created_at >= $2
                 AND pt.created_at <= $3`,
              [organizationId, startDate, endDate, 'billed']
            )
          : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
      ]);
      const coveredRows: Array<{ txn_id: string; txn_created_at?: unknown }> = [
        ...(vpsTxnResult.rows as Array<{ txn_id: string; txn_created_at?: unknown }>),
        ...(egressTxnResult.rows as Array<{ txn_id: string; txn_created_at?: unknown }>),
      ];
      const coveredTransactionIds = coveredRows.map((row) => String(row.txn_id));

      // Store invoice. A debit already named by another invoice (a manual
      // receipt or a prior daily usage statement) must not be invoiced again
      // — that would double-count the charge on the AR ledger. Same guard
      // (and advisory lock) as the /from-transaction handler above.
      const invoiceId: string | null = await dbTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1)', [USAGE_STATEMENT_LOCK_KEY]);

        const receiptedIds = await findReceiptedTransactionIds(
          organizationId,
          coveredRows.map((row) => ({ id: String(row.txn_id), createdAt: row.txn_created_at })),
          earliestDateOf(coveredRows.map((row) => row.txn_created_at)),
          client
        );
        if (receiptedIds.size > 0) {
          return null;
        }

        return InvoiceService.createInvoice(
          organizationId,
          invoiceNumber,
          htmlContent,
          {
            ...invoiceData,
            sourceType: 'service_billing',
            includesEgress: egressInvoiceItems.length > 0,
            egressItemCount: egressInvoiceItems.length,
            coveredTransactionIds,
          } as Record<string, unknown>,
          invoiceData.total,
          invoiceData.currency || 'USD',
          client
        );
      });

      if (invoiceId === null) {
        return res.status(409).json({
          success: false,
          error: 'An invoice already covers one or more of the billed transactions',
          code: 'transaction_already_invoiced',
        });
      }

      res.json({
        success: true,
        invoiceId,
        invoiceNumber,
        itemCount: invoiceData.items.length,
        total: invoiceData.total,
      });
    } catch (error) {
      console.error('Create invoice from billing cycles error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

/**
 * Create invoice from Enhance hosting billing cycles.
 */
router.post(
  '/from-hosting-cycles',
  [
    body('subscriptionId')
      .optional()
      .isUUID()
      .withMessage('Subscription ID must be a valid UUID'),
    body('startDate')
      .optional()
      .isISO8601()
      .withMessage('Start date must be a valid ISO 8601 date'),
    body('endDate')
      .optional()
      .isISO8601()
      .withMessage('End date must be a valid ISO 8601 date'),
  ],
  requireOrganization,
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: 'Validation failed',
          details: errors.array(),
        });
      }

      const billingContext = await getBillingContext(req, res, 'billing_manage');
      if (!billingContext) return;
      const { organizationId, userId } = billingContext;
      const invoiceNumber = `INV-HOST-${Date.now()}`;
      const subscriptionId = req.body.subscriptionId as string | undefined;
      const endDate = req.body.endDate ? new Date(req.body.endDate) : new Date();
      const startDate = req.body.startDate
        ? new Date(req.body.startDate)
        : new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);

      const params: unknown[] = [organizationId, startDate, endDate];
      let subscriptionFilter = '';
      if (subscriptionId) {
        params.push(subscriptionId);
        subscriptionFilter = ` AND hbc.hosting_subscription_id = $${params.length}`;
      }

      const result = await query(
        `SELECT hbc.*, hs.created_by, org.name as organization_name
         FROM hosting_billing_cycles hbc
         JOIN hosting_subscriptions hs ON hs.id = hbc.hosting_subscription_id
         JOIN organizations org ON org.id = hbc.organization_id
         WHERE hbc.organization_id = $1
           AND hbc.status IN ('paid', 'refunded')
           AND hbc.period_start >= $2
           AND hbc.period_start <= $3
           ${subscriptionFilter}
         ORDER BY hbc.period_start ASC`,
        params
      );

      if (result.rows.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No paid hosting billing cycles found for the specified period',
        });
      }

      let userName: string | undefined;
      let userEmail: string | undefined;
      try {
        const userResult = await query(
          'SELECT name, email FROM users WHERE id = $1',
          [userId]
        );
        if (userResult.rows.length > 0) {
          userName = userResult.rows[0].name || undefined;
          userEmail = userResult.rows[0].email || undefined;
        }
      } catch (error) {
        console.error('Failed to fetch user data for hosting invoice:', error);
      }

      const organizationName = result.rows[0]?.organization_name || undefined;
      const invoiceData = InvoiceService.generateInvoiceFromHostingCycles(
        organizationId,
        result.rows.map((row) => ({
          domain: row.domain,
          planName: row.plan_name,
          cycleType: row.cycle_type,
          periodStart: new Date(row.period_start),
          periodEnd: new Date(row.period_end),
          amount: parseFloat(row.amount),
        })),
        invoiceNumber,
        'USD',
        userId,
        userName,
        userEmail,
        organizationName
      );

      const walletBalances = await InvoiceService.resolveWalletBalances(organizationId, {
        transactionIds: result.rows
          .map((row) => row.payment_transaction_id)
          .filter(Boolean),
      });
      invoiceData.walletBalanceBefore = walletBalances.walletBalanceBefore;
      invoiceData.walletBalanceAfter = walletBalances.walletBalanceAfter;

      const themeConfig = await themeService.getThemeConfig();
      const themePalette = resolveThemePalette(themeConfig);
      const htmlContent = await InvoiceService.generateInvoiceHTML(
        invoiceData,
        resolveCompanyName(),
        resolveCompanyLogo(),
        themePalette
      );

      const invoiceId = await InvoiceService.createInvoice(
        organizationId,
        invoiceNumber,
        htmlContent,
        {
          ...invoiceData,
          sourceType: 'hosting_billing_cycles',
          hostingBillingCycleIds: result.rows.map((row) => row.id),
          hostingSubscriptionId: subscriptionId ?? null,
        } as Record<string, unknown>,
        invoiceData.total,
        invoiceData.currency || 'USD'
      );

      await query(
        `UPDATE hosting_billing_cycles
         SET invoice_id = COALESCE(invoice_id, $1),
             updated_at = now()
         WHERE id = ANY($2::uuid[])
           AND organization_id = $3`,
        [invoiceId, result.rows.map((row) => row.id), organizationId]
      );

      res.json({
        success: true,
        invoiceId,
        invoiceNumber,
        itemCount: invoiceData.items.length,
        total: invoiceData.total,
      });
    } catch (error) {
      console.error('Create invoice from hosting cycles error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
      });
    }
  }
);

export default router;
