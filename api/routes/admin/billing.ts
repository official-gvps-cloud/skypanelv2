
import express, { Request, Response } from 'express';
import { body, param, query as queryValidator, validationResult } from 'express-validator';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';
import { query, transaction } from '../../lib/database.js';
import { logActivity } from '../../services/activityLogger.js';
import { InvoiceService } from '../../services/invoiceService.js';
import { getInvoice as getLedgerInvoice } from '../../services/invoiceLedgerService.js';
import {
  generateDailyUsageStatements,
  DEFAULT_STATEMENT_LOOKBACK_DAYS,
  MAX_STATEMENT_LOOKBACK_DAYS,
} from '../../services/usageStatementService.js';
import { resolveThemePalette, themeService } from '../../services/themeService.js';
import { sendAccountNotificationEmail } from '../../services/emailService.js';
import { sanitizeCsvCell } from './activity.js';
import { externalCashReceiptSql } from '../../lib/spendAccounting.js';

const router = express.Router();

// Apply admin authentication to all routes
router.use(authenticateToken, requireAdmin);

class CreditLimitExceededError extends Error {
  constructor(creditLimit: number) {
    super(`Adjustment would exceed the organization's credit limit of ${creditLimit.toFixed(2)} USD`);
    this.name = 'CreditLimitExceededError';
  }
}

/**
 * Resolve a user's organization for a billing adjustment, along with its
 * billing overrides (migration 095) - first membership by join date (matches
 * resolveOrganizationIdForUser's fallback order), not just ownership, so a
 * non-owner member's org wallet can be credited/debited too.
 * NULL overrides mean "not set" - callers treat that as 0% discount / no
 * credit limit.
 */
async function resolveOrganizationForBillingUser(userId: string): Promise<{
  organizationId: string;
  discountPercent: number;
  creditLimit: number | null;
} | null> {
  const orgResult = await query(
    `SELECT o.id, o.discount_percent, o.credit_limit
     FROM organization_members om
     JOIN organizations o ON o.id = om.organization_id
     WHERE om.user_id = $1
     ORDER BY om.created_at ASC
     LIMIT 1`,
    [userId],
  );
  if (orgResult.rows.length === 0) return null;

  return {
    organizationId: orgResult.rows[0].id,
    discountPercent: orgResult.rows[0].discount_percent != null ? Number(orgResult.rows[0].discount_percent) : 0,
    creditLimit: orgResult.rows[0].credit_limit != null ? Number(orgResult.rows[0].credit_limit) : null,
  };
}

/**
 * Apply a manual credit/debit adjustment to an organization's wallet,
 * applying the org's discount_percent to a debit and enforcing its
 * credit_limit (both from migration 095, NULL = not set). Locks the wallet
 * row for the duration of the check-then-debit (B-SEC-004 pattern) so a
 * concurrent request can't race past the credit-limit check.
 * Shared by the single-user and bulk manual-adjustment routes below.
 */
async function applyManualWalletAdjustment(params: {
  organizationId: string;
  type: 'credit' | 'debit';
  requestedAmount: number;
  description: string;
  adminId: string;
  discountPercent: number;
  creditLimit: number | null;
  /** Only apply org discount_percent when explicitly opted in (default: exact amount). */
  applyDiscount?: boolean;
}): Promise<{ id: string; balance: number; metadata: Record<string, unknown>; finalAmount: number }> {
  const {
    organizationId,
    type,
    requestedAmount,
    description,
    adminId,
    discountPercent,
    creditLimit,
    applyDiscount = false,
  } = params;
  // Discount only on debit, and only when the admin opts in via applyDiscount.
  const effectiveAmount =
    type === 'debit' && applyDiscount && discountPercent > 0
      ? Number((requestedAmount * (1 - discountPercent / 100)).toFixed(6))
      : requestedAmount;
  const finalAmount = type === 'debit' ? -effectiveAmount : effectiveAmount;

  const result = await transaction(async (client) => {
    const walletResult = await client.query(
      'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
      [organizationId],
    );

    let currentBalance = 0;
    if (walletResult.rows.length === 0) {
      // Wallet should exist from org creation, but auto-vivify defensively.
      await client.query(
        'INSERT INTO wallets (organization_id, balance) VALUES ($1, 0)',
        [organizationId],
      );
    } else {
      currentBalance = parseFloat(walletResult.rows[0].balance);
    }

    const projectedBalance = Number((currentBalance + finalAmount).toFixed(6));
    if (type === 'debit' && creditLimit != null && projectedBalance < -creditLimit) {
      throw new CreditLimitExceededError(creditLimit);
    }

    await client.query(
      'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE organization_id = $2',
      [projectedBalance, organizationId],
    );

    const metadata = {
      admin_id: adminId,
      reason: description,
      balance_after: projectedBalance,
      type,
      requested_amount: requestedAmount,
      discount_percent: applyDiscount ? discountPercent : 0,
      apply_discount: applyDiscount && type === 'debit',
      final_amount: finalAmount,
    };

    const txResult = await client.query(
      `INSERT INTO payment_transactions
       (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
       VALUES ($1, $2, 'USD', 'manual_adjustment', 'admin', 'completed', $3, $4)
       RETURNING id`,
      [organizationId, finalAmount, description, JSON.stringify(metadata)],
    );

    return { id: txResult.rows[0].id, balance: projectedBalance, metadata };
  });

  return { ...result, finalAmount };
}

/**
 * Get billing overview statistics
 */
router.get('/stats', async (_req: Request, res: Response) => {
  try {
    // Total cash received from completed external payments. Internal wallet
    // transfers are ledger movements, not new revenue.
    const revenueResult = await query(`
      SELECT SUM(amount) as total
      FROM payment_transactions
      WHERE status = 'completed'
        AND amount > 0
        AND payment_method != 'manual_adjustment'
        AND ${externalCashReceiptSql()}
    `);

    // Total Wallet Balance across all organizations (single main wallet)
    const walletBalanceResult = await query(`
      SELECT COALESCE((SELECT SUM(balance) FROM wallets), 0) as total
    `);

    // Total Transactions Count
    const transactionCountResult = await query(`
      SELECT COUNT(*) as total
      FROM payment_transactions
    `);
    
    // Pending Invoices / Negative Balances (if we allowed overdraft, but wallets are prepaid. 
    // We can count users with low balance < 5)
    const lowBalanceResult = await query(`
      SELECT COUNT(*) as total
      FROM wallets
      WHERE balance < 5
    `);

    // Monthly Revenue (Last 6 months)
    const monthlyRevenueResult = await query(`
      SELECT
        TO_CHAR(created_at, 'YYYY-MM') as month,
        SUM(amount) as total
      FROM payment_transactions
      WHERE status = 'completed' AND amount > 0
        AND created_at >= NOW() - INTERVAL '6 months'
        AND ${externalCashReceiptSql()}
      GROUP BY month
      ORDER BY month ASC
    `);

    // Ensure we always have 6 months of data, even if empty
    const last6Months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      last6Months.push(`${year}-${month}`);
    }

    const monthlyRevenueMap = new Map<string, number>();
    last6Months.forEach(m => monthlyRevenueMap.set(m, 0));

    monthlyRevenueResult.rows.forEach(row => {
      if (monthlyRevenueMap.has(row.month)) {
        monthlyRevenueMap.set(row.month, parseFloat(row.total));
      }
    });

    res.json({
      success: true,
      stats: {
        totalRevenue: parseFloat(revenueResult.rows[0]?.total || '0'),
        totalWalletBalance: parseFloat(walletBalanceResult.rows[0]?.total || '0'),
        totalTransactions: parseInt(transactionCountResult.rows[0]?.total || '0'),
        lowBalanceCount: parseInt(lowBalanceResult.rows[0]?.total || '0'),
        monthlyRevenue: last6Months.map(month => ({
          month,
          amount: monthlyRevenueMap.get(month)
        }))
      }
    });
  } catch (error) {
    console.error('Get billing stats error:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

/**
 * List users with billing information
 */
router.get('/users', 
  [
    queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
    queryValidator('offset').optional().isInt({ min: 0 }),
    queryValidator('search').optional().isString(),
    queryValidator('sort').optional().isIn(['balance_desc', 'balance_asc', 'name_asc', 'email_asc', 'created_desc'])
  ],
  async (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;
      const search = req.query.search as string;
      const sort = req.query.sort as string || 'created_desc';

      let orderBy = 'u.created_at DESC';
      if (sort === 'balance_desc') orderBy = 'w.balance DESC NULLS LAST';
      if (sort === 'balance_asc') orderBy = 'w.balance ASC NULLS LAST';
      if (sort === 'name_asc') orderBy = 'u.name ASC';
      if (sort === 'email_asc') orderBy = 'u.email ASC';

      const whereClauses = ['1=1'];
      const params: any[] = [];

      if (search) {
        params.push(`%${search}%`);
        whereClauses.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR o.name ILIKE $${params.length})`);
      }

      // Main query joining users -> organization (via membership, not just
      // ownership - a user who belongs to but doesn't own an org still has
      // a wallet to bill) -> wallets. Picks each user's first org membership
      // by join date, matching resolveOrganizationIdForUser's fallback order.
      const sql = `
        SELECT
          u.id,
          u.name,
          u.email,
          u.created_at,
          o.id as organization_id,
          o.name as organization_name,
          w.balance,
          w.currency,
          (
            SELECT COUNT(*)
            FROM vps_instances v
            WHERE v.organization_id = o.id
              AND v.status <> 'deleted'
              AND COALESCE(v.configuration->>'billingMode','') <> 'platform_included'
          ) as active_services
        FROM users u
        LEFT JOIN LATERAL (
          SELECT om.organization_id
          FROM organization_members om
          WHERE om.user_id = u.id
          ORDER BY om.created_at ASC
          LIMIT 1
        ) primary_org ON true
        LEFT JOIN organizations o ON o.id = primary_org.organization_id
        LEFT JOIN wallets w ON w.organization_id = o.id
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY ${orderBy}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `;

      const countSql = `
        SELECT COUNT(*) as total
        FROM users u
        LEFT JOIN LATERAL (
          SELECT om.organization_id
          FROM organization_members om
          WHERE om.user_id = u.id
          ORDER BY om.created_at ASC
          LIMIT 1
        ) primary_org ON true
        LEFT JOIN organizations o ON o.id = primary_org.organization_id
        WHERE ${whereClauses.join(' AND ')}
      `;

      params.push(limit, offset);

      const [usersResult, countResult] = await Promise.all([
        query(sql, params),
        query(countSql, params.slice(0, -2)) // Exclude limit/offset for count
      ]);

      res.json({
        success: true,
        users: usersResult.rows.map(row => ({
          ...row,
          balance: parseFloat(row.balance || '0'),
          active_services: parseInt(row.active_services || '0')
        })),
        pagination: {
          total: parseInt(countResult.rows[0]?.total || '0'),
          limit,
          offset
        }
      });
    } catch (error) {
      console.error('Get billing users error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * List all transactions (Global)
 */
router.get('/transactions',
  [
    queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
    queryValidator('offset').optional().isInt({ min: 0 }),
    queryValidator('status').optional().isIn(['completed', 'failed', 'refunded']),
    queryValidator('type').optional().isIn(['credit', 'debit']),
    queryValidator('userId').optional().isUUID()
  ],
  async (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;
      const status = req.query.status as string;
      const type = req.query.type as string;
      const userId = req.query.userId as string;

      const whereClauses = ['1=1'];
      const params: any[] = [];

      if (status) {
        params.push(status);
        whereClauses.push(`pt.status = $${params.length}`);
      }

      if (userId) {
        // Filter by organization membership, not just ownership - a user who
        // belongs to (but doesn't own) an org still needs their org's
        // transactions to show up here.
        params.push(userId);
        whereClauses.push(`EXISTS (
          SELECT 1 FROM organization_members om
          WHERE om.organization_id = o.id AND om.user_id = $${params.length}
        )`);
      }

      if (type === 'credit') {
        whereClauses.push(`pt.amount >= 0`);
      } else if (type === 'debit') {
        whereClauses.push(`pt.amount < 0`);
      }

      const sql = `
        SELECT
          pt.*,
          o.name as organization_name,
          owner.id as owner_id,
          owner.email as user_email,
          owner.name as user_name
        FROM payment_transactions pt
        JOIN organizations o ON pt.organization_id = o.id
        JOIN users owner ON o.owner_id = owner.id
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY pt.created_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `;

      const countSql = `
        SELECT COUNT(*) as total
        FROM payment_transactions pt
        JOIN organizations o ON pt.organization_id = o.id
        WHERE ${whereClauses.join(' AND ')}
      `;

      params.push(limit, offset);

      const [txResult, countResult] = await Promise.all([
        query(sql, params),
        query(countSql, params.slice(0, -2))
      ]);

      res.json({
        success: true,
        transactions: txResult.rows.map(row => ({
          ...row,
          amount: parseFloat(row.amount),
          metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
        })),
        pagination: {
          total: parseInt(countResult.rows[0]?.total || '0'),
          limit,
          offset
        }
      });
    } catch (error) {
      console.error('Get all transactions error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

const safeParseNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const categorizeTransactionDescription = (
  description: string | null | undefined,
): 'volume' | 'reserved_ip' | 'other' => {
  if (!description) return 'other';
  const d = description.toLowerCase();
  if (d.startsWith('volume hourly billing')) {
    return 'volume';
  }
  if (
    d.startsWith('reserved ip hourly billing') ||
    d.startsWith('reserved ip creation') ||
    d.startsWith('reserved ip release settle')
  ) {
    return 'reserved_ip';
  }
  return 'other';
};

/**
 * Get a single transaction by ID (global, no org filter)
 */
router.get(
  '/transactions/:transactionId',
  [
    param('transactionId').isUUID().withMessage('Transaction ID must be a valid UUID'),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const { transactionId } = req.params;

      const result = await query(
        `SELECT pt.id, pt.organization_id, pt.amount, pt.currency, pt.payment_method,
                pt.payment_provider, pt.provider_transaction_id, pt.status, pt.description,
                pt.metadata, pt.created_at, pt.updated_at,
                o.name AS organization_name,
                vb.volume_id, vb.size_gb AS vb_size_gb, vb.hours_billed AS vb_hours_billed,
                vb.price_per_gb_hour AS vb_rate, vb.billing_period_start AS vb_period_start,
                vb.billing_period_end AS vb_period_end,
                v.label AS volume_label, v.region AS volume_region, v.vps_id AS volume_vps_id,
                vi.label AS vps_label,
                rib.reserved_ip_id, rib.hours_billed AS rib_hours_billed,
                rib.hourly_rate AS rib_rate, rib.billing_period_start AS rib_period_start,
                rib.billing_period_end AS rib_period_end,
                ri.address AS reserved_ip_address, ri.region AS reserved_ip_region
         FROM payment_transactions pt
         JOIN organizations o ON pt.organization_id = o.id
         LEFT JOIN volume_billing vb ON vb.payment_transaction_id = pt.id
         LEFT JOIN volumes v ON v.id = vb.volume_id
         LEFT JOIN vps_instances vi ON vi.id = v.vps_id
         LEFT JOIN reserved_ip_billing rib ON rib.payment_transaction_id = pt.id
         LEFT JOIN reserved_ips ri ON ri.id = rib.reserved_ip_id
         WHERE pt.id = $1
         LIMIT 1`,
        [transactionId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Transaction not found' });
      }

      const row = result.rows[0];
      const amount = safeParseNumber(row.amount) ?? 0;
      let metadataRaw = row.metadata;
      if (typeof row.metadata === 'string') {
        try {
          metadataRaw = JSON.parse(row.metadata);
        } catch {
          metadataRaw = null;
        }
      }
      const metadata =
        metadataRaw && typeof metadataRaw === 'object' ? metadataRaw : null;
      const metadataBalance =
        metadata?.balance_after ??
        metadata?.balanceAfter ??
        metadata?.balance ??
        null;
      const balanceAfter = safeParseNumber(metadataBalance);
      const metadataBalanceBefore =
        metadata?.balance_before ?? metadata?.balanceBefore ?? null;
      const balanceBefore =
        safeParseNumber(metadataBalanceBefore) ??
        (balanceAfter !== null
          ? parseFloat((balanceAfter - amount).toFixed(6))
          : null);

      const volumeBilling =
        row.volume_id != null
          ? {
              volume_id: row.volume_id,
              volume_label: row.volume_label ?? null,
              volume_region: row.volume_region ?? null,
              vps_id: row.volume_vps_id ?? null,
              vps_label: row.vps_label ?? null,
              size_gb: row.vb_size_gb != null ? Number(row.vb_size_gb) : null,
              hours_billed:
                row.vb_hours_billed != null ? Number(row.vb_hours_billed) : null,
              price_per_gb_hour: row.vb_rate != null ? Number(row.vb_rate) : null,
              billing_period_start: row.vb_period_start ?? null,
              billing_period_end: row.vb_period_end ?? null,
            }
          : null;
      const reservedIpBilling =
        row.reserved_ip_id != null
          ? {
              reserved_ip_id: row.reserved_ip_id,
              address: row.reserved_ip_address ?? null,
              region: row.reserved_ip_region ?? null,
              hours_billed:
                row.rib_hours_billed != null ? Number(row.rib_hours_billed) : null,
              hourly_rate: row.rib_rate != null ? Number(row.rib_rate) : null,
              billing_period_start: row.rib_period_start ?? null,
              billing_period_end: row.rib_period_end ?? null,
            }
          : null;
      const category = volumeBilling
        ? 'volume'
        : reservedIpBilling
          ? 'reserved_ip'
          : categorizeTransactionDescription(row.description);

      res.json({
        success: true,
        transaction: {
          id: row.id,
          organizationId: row.organization_id,
          organizationName: row.organization_name,
          amount,
          currency: row.currency,
          paymentMethod: row.payment_method,
          provider: row.payment_provider,
          providerPaymentId: row.provider_transaction_id,
          status: row.status,
          description: row.description || 'Wallet transaction',
          type: amount >= 0 ? 'credit' : 'debit',
          balanceBefore,
          balanceAfter,
          metadata,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          category,
          volumeBilling,
          reservedIpBilling,
        },
      });
    } catch (error) {
      console.error('Get admin transaction details error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  },
);

/**
 * Generate invoice from a specific transaction (Admin)
 */
router.post(
  '/transactions/:transactionId/invoice',
  [
    param('transactionId').isUUID().withMessage('Transaction ID must be a valid UUID'),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const { transactionId } = req.params;

      const txResult = await query(
        `SELECT
          pt.id,
          pt.organization_id,
          pt.amount,
          pt.currency,
          pt.description,
          pt.created_at,
          pt.metadata,
          o.owner_id as user_id
        FROM payment_transactions pt
        JOIN organizations o ON pt.organization_id = o.id
        WHERE pt.id = $1
        LIMIT 1`,
        [transactionId]
      );

      if (txResult.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Transaction not found' });
      }

      const tx = txResult.rows[0];
      const invoiceNumber = `INV-ADMIN-TXN-${Date.now()}`;
      const amountRaw = typeof tx.amount === 'string' ? parseFloat(tx.amount) : Number(tx.amount ?? 0);
      const amount = Number.isFinite(amountRaw) ? amountRaw : 0;
      const currency = (tx.currency || 'USD').toUpperCase();
      const createdAtIso = tx.created_at ? new Date(tx.created_at).toISOString() : undefined;

      // If this transaction was a manual-adjustment debit that had the org's
      // discount_percent applied (see POST /transactions above), break the
      // invoice out into a "before discount" line + a discount credit line
      // instead of a single already-net amount, so the discount is visible
      // in the invoice math rather than silently baked in.
      const txMetadata = typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : tx.metadata;
      const discountPercent = txMetadata?.discount_percent != null ? Number(txMetadata.discount_percent) : 0;
      const requestedAmount = txMetadata?.requested_amount != null ? Number(txMetadata.requested_amount) : null;

      const lineItems = (discountPercent > 0 && requestedAmount != null && amount < 0)
        ? [
            {
              description: tx.description || 'Wallet transaction',
              amount: -requestedAmount,
              currency,
              createdAt: createdAtIso,
            },
            {
              description: `Organization discount (${discountPercent}%)`,
              amount: Number((requestedAmount * discountPercent / 100).toFixed(6)),
              currency,
              createdAt: createdAtIso,
            },
          ]
        : [
            {
              description: tx.description || 'Wallet transaction',
              amount,
              currency,
              createdAt: createdAtIso,
            },
          ];

      const invoiceData = InvoiceService.generateInvoiceFromTransactions(
        tx.organization_id,
        lineItems,
        invoiceNumber,
        tx.user_id || undefined
      );

      const themeConfig = await themeService.getThemeConfig();
      const themePalette = resolveThemePalette(themeConfig);
      const htmlContent = await InvoiceService.generateInvoiceHTML(invoiceData, undefined, undefined, themePalette);

      const invoiceId = await InvoiceService.createInvoice(
        tx.organization_id,
        invoiceNumber,
        htmlContent,
        {
          ...invoiceData,
          sourceTransactionId: tx.id,
          generatedBy: 'admin',
        } as unknown as Record<string, unknown>,
        invoiceData.total,
        invoiceData.currency || 'USD'
      );

      return res.json({
        success: true,
        invoiceId,
        invoiceNumber,
      });
    } catch (error) {
      console.error('Generate admin transaction invoice error:', error);
      return res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Create a manual transaction (Admin adjustment)
 */
router.post('/transactions',
  [
    body('userId').isUUID().withMessage('User ID is required'),
    body('amount').isFloat().withMessage('Amount must be a number'),
    body('type').isIn(['credit', 'debit']).withMessage('Type must be credit or debit'),
    body('description').isString().notEmpty().withMessage('Description is required'),
    body('sendEmail').optional().isBoolean(),
    body('applyDiscount').optional().isBoolean(),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const { userId, amount, type, description, sendEmail, applyDiscount } = req.body;
      const adminId = (req as any).user.id;

      const org = await resolveOrganizationForBillingUser(userId);
      if (!org) {
        return res.status(404).json({ success: false, error: 'User does not have an organization' });
      }

      let txId: string;
      let newBalance: number;
      let finalAmount: number;
      try {
        const result = await applyManualWalletAdjustment({
          organizationId: org.organizationId,
          type,
          requestedAmount: Math.abs(parseFloat(amount)),
          description,
          adminId,
          discountPercent: org.discountPercent,
          creditLimit: org.creditLimit,
          applyDiscount: applyDiscount === true,
        });

        txId = result.id;
        newBalance = result.balance;
        finalAmount = result.finalAmount;

        // Log Activity
        await logActivity({
          userId: adminId, // Admin performed the action
          organizationId: org.organizationId,
          eventType: 'billing.adjustment',
          entityType: 'payment_transaction',
          entityId: txId,
          message: `Admin adjusted balance by ${finalAmount} USD. Reason: ${description}`,
          status: 'success',
          metadata: result.metadata,
        }, req);
      } catch (txError: any) {
        if (txError instanceof CreditLimitExceededError) {
          return res.status(400).json({ success: false, error: txError.message });
        }
        throw txError;
      }

      // Send Email
      if (sendEmail) {
        const userResult = await query('SELECT email, name FROM users WHERE id = $1', [userId]);
        if (userResult.rows.length > 0 && userResult.rows[0].email) {
          const user = userResult.rows[0];
          await sendAccountNotificationEmail({
            to: user.email,
            name: user.name,
            category: 'billing',
            title: 'Billing Adjustment',
            message: `An administrator has adjusted your balance by ${finalAmount} USD. Reason: ${description}. Your new balance is ${newBalance} USD.`,
            eventType: 'billing.adjustment'
          });
        }
      }

      res.json({
        success: true,
        transactionId: txId,
        newBalance,
      });

    } catch (error) {
      console.error('Create manual transaction error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Bulk manual transaction (Admin adjustment across multiple clients)
 * Reuses the { processed, skipped } response shape already proven by
 * admin/users.ts's POST /bulk-delete.
 */
router.post('/transactions/bulk-adjust',
  [
    body('userIds').isArray({ min: 1 }).withMessage('userIds must be a non-empty array'),
    body('userIds.*').isUUID().withMessage('Each userId must be a valid UUID'),
    body('amount').isFloat().withMessage('Amount must be a number'),
    body('type').isIn(['credit', 'debit']).withMessage('Type must be credit or debit'),
    body('description').isString().notEmpty().withMessage('Description is required'),
    body('applyDiscount').optional().isBoolean(),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const {
        userIds,
        amount,
        type,
        description,
        applyDiscount,
      }: {
        userIds: string[];
        amount: number;
        type: 'credit' | 'debit';
        description: string;
        applyDiscount?: boolean;
      } = req.body;
      const adminId = (req as any).user.id;
      const requestedAmount = Math.abs(parseFloat(String(amount)));
      const shouldApplyDiscount = applyDiscount === true;

      const adjusted: { userId: string; transactionId: string; newBalance: number }[] = [];
      const skipped: { userId: string; reason: string }[] = [];

      for (const userId of userIds) {
        const org = await resolveOrganizationForBillingUser(userId);
        if (!org) {
          skipped.push({ userId, reason: 'User does not have an organization' });
          continue;
        }

        try {
          const result = await applyManualWalletAdjustment({
            organizationId: org.organizationId,
            type,
            requestedAmount,
            description,
            adminId,
            discountPercent: org.discountPercent,
            creditLimit: org.creditLimit,
            applyDiscount: shouldApplyDiscount,
          });

          adjusted.push({ userId, transactionId: result.id, newBalance: result.balance });

          await logActivity({
            userId: adminId,
            organizationId: org.organizationId,
            eventType: 'billing.adjustment',
            entityType: 'payment_transaction',
            entityId: result.id,
            message: `Admin bulk-adjusted balance by ${result.finalAmount} USD. Reason: ${description}`,
            status: 'success',
            metadata: result.metadata,
          }, req);
        } catch (txError: any) {
          if (txError instanceof CreditLimitExceededError) {
            skipped.push({ userId, reason: txError.message });
            continue;
          }
          console.error(`Bulk adjustment failed for user ${userId}:`, txError);
          skipped.push({ userId, reason: 'Adjustment failed' });
        }
      }

      res.json({ success: true, adjusted, skipped });
    } catch (error) {
      console.error('Bulk manual transaction error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * List all invoices (Global)
 */
router.get('/invoices',
  [
    queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
    queryValidator('offset').optional().isInt({ min: 0 }),
    queryValidator('userId').optional().isUUID()
  ],
  async (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;
      const userId = req.query.userId as string;

      const { invoices, total } = await InvoiceService.listAllInvoices(limit, offset, userId);

      res.json({
        success: true,
        invoices,
        pagination: {
          total,
          limit,
          offset
        }
      });
    } catch (error) {
      console.error('List invoices error:', error);
      res.json({ success: true, invoices: [] }); 
    }
  }
);

/**
 * Generate daily usage statement invoices (Admin)
 *
 * Manually triggers the same idempotent statement pass the hourly billing
 * tick runs: one paid invoice per organization per completed UTC day for
 * wallet debits that have no other invoice. Useful for backfills and for
 * verifying the platform-wide invoices ledger without waiting for the tick.
 */
router.post('/invoices/generate-statements',
  [
    body('lookbackDays').optional().isInt({ min: 1, max: MAX_STATEMENT_LOOKBACK_DAYS })
      .withMessage(`lookbackDays must be between 1 and ${MAX_STATEMENT_LOOKBACK_DAYS}`),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const lookbackDays = req.body.lookbackDays
        ? Number(req.body.lookbackDays)
        : undefined;
      const result = await generateDailyUsageStatements({
        lookbackDays,
        generatedBy: 'admin',
      });

      if (result.created.length > 0) {
        await logActivity(
          {
            userId: (req as Request & { user?: { id?: string } }).user?.id || '',
            organizationId: null,
            eventType: 'invoice.statements_generated',
            entityType: 'invoice',
            entityId: null,
            message: `Generated ${result.created.length} daily usage statement invoice(s)`,
            status: 'success',
            metadata: {
              lookbackDays: lookbackDays ?? DEFAULT_STATEMENT_LOOKBACK_DAYS,
              statements: result.created.map((statement) => ({
                organizationId: statement.organizationId,
                statementDay: statement.statementDay,
                invoiceNumber: statement.invoiceNumber,
                totalAmount: statement.totalAmount,
              })),
            },
          },
          req,
        );
      }

      return res.json({
        success: true,
        createdCount: result.created.length,
        created: result.created,
        locked: result.locked,
      });
    } catch (error) {
      console.error('Generate daily usage statements error:', error);
      return res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Get invoice details (Admin) — includes line items and payment history.
 */
router.get('/invoices/:id',
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const invoice = await getLedgerInvoice(id);

      if (!invoice) {
        return res.status(404).json({ success: false, error: 'Invoice not found' });
      }

      res.json({ success: true, invoice });
    } catch (error) {
      console.error('Get invoice error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Download invoice (Admin)
 */
router.get('/invoices/:id/download',
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const invoice = await InvoiceService.getInvoiceById(id);

      if (!invoice) {
        return res.status(404).json({ success: false, error: 'Invoice not found' });
      }

      const themeConfig = await themeService.getThemeConfig();
      const themePalette = resolveThemePalette(themeConfig);
      const pdfBuffer = await InvoiceService.generateInvoicePDF(invoice, undefined, themePalette);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="invoice-${invoice.invoiceNumber}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      console.error('Download invoice error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Dunning / overdue dashboard: organizations with a low wallet or hosting
 * wallet balance. Expands the /stats "low balance count" query into a full,
 * paginated, actionable list with a suspend entry point.
 */
router.get('/dunning',
  [
    queryValidator('threshold').optional().isFloat({ min: 0 }),
    queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
    queryValidator('offset').optional().isInt({ min: 0 }),
  ],
  async (req: Request, res: Response) => {
    try {
      const threshold = parseFloat(req.query.threshold as string) || 5;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;

      const sql = `
        SELECT
          o.id as organization_id,
          o.name as organization_name,
          o.status,
          owner.id as owner_id,
          owner.name as owner_name,
          owner.email as owner_email,
          COALESCE(w.balance, 0) as balance,
          (
            SELECT COUNT(*) FROM vps_instances v
            WHERE v.organization_id = o.id
              AND v.status <> 'deleted'
              AND COALESCE(v.configuration->>'billingMode','') <> 'platform_included'
          ) as active_services
        FROM organizations o
        LEFT JOIN users owner ON owner.id = o.owner_id
        LEFT JOIN wallets w ON w.organization_id = o.id
        WHERE COALESCE(w.balance, 0) < $1
        ORDER BY COALESCE(w.balance, 0) ASC
        LIMIT $2 OFFSET $3
      `;
      const countSql = `
        SELECT COUNT(*) as total
        FROM organizations o
        LEFT JOIN wallets w ON w.organization_id = o.id
        WHERE COALESCE(w.balance, 0) < $1
      `;

      const [orgsResult, countResult] = await Promise.all([
        query(sql, [threshold, limit, offset]),
        query(countSql, [threshold]),
      ]);

      res.json({
        success: true,
        threshold,
        organizations: orgsResult.rows.map((row: any) => ({
          ...row,
          balance: parseFloat(row.balance),
          active_services: parseInt(row.active_services || '0'),
        })),
        pagination: {
          total: parseInt(countResult.rows[0]?.total || '0'),
          limit,
          offset,
        },
      });
    } catch (error) {
      console.error('Get dunning list error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * List billing disputes/chargebacks
 */
router.get('/disputes',
  [
    queryValidator('status').optional().isIn(['open', 'under_review', 'resolved', 'closed']),
    queryValidator('organization_id').optional().isUUID(),
    queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
    queryValidator('offset').optional().isInt({ min: 0 }),
  ],
  async (req: Request, res: Response) => {
    try {
      const status = req.query.status as string | undefined;
      const organizationId = req.query.organization_id as string | undefined;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;

      const whereClauses = ['1=1'];
      const params: any[] = [];
      if (status) {
        params.push(status);
        whereClauses.push(`d.status = $${params.length}`);
      }
      if (organizationId) {
        params.push(organizationId);
        whereClauses.push(`d.organization_id = $${params.length}`);
      }

      const sql = `
        SELECT d.*, o.name as organization_name, pt.amount as transaction_amount,
               pt.description as transaction_description, u.email as created_by_email
        FROM billing_disputes d
        JOIN organizations o ON o.id = d.organization_id
        JOIN payment_transactions pt ON pt.id = d.transaction_id
        LEFT JOIN users u ON u.id = d.created_by
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY d.opened_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `;
      const countSql = `SELECT COUNT(*) as total FROM billing_disputes d WHERE ${whereClauses.join(' AND ')}`;
      params.push(limit, offset);

      const [disputesResult, countResult] = await Promise.all([
        query(sql, params),
        query(countSql, params.slice(0, -2)),
      ]);

      res.json({
        success: true,
        disputes: disputesResult.rows.map((row: any) => ({
          ...row,
          transaction_amount: row.transaction_amount != null ? parseFloat(row.transaction_amount) : null,
        })),
        pagination: {
          total: parseInt(countResult.rows[0]?.total || '0'),
          limit,
          offset,
        },
      });
    } catch (error) {
      console.error('List billing disputes error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Get a single billing dispute
 */
router.get('/disputes/:id',
  [param('id').isUUID()],
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const result = await query(
        `SELECT d.*, o.name as organization_name, pt.amount as transaction_amount,
                pt.description as transaction_description, u.email as created_by_email
         FROM billing_disputes d
         JOIN organizations o ON o.id = d.organization_id
         JOIN payment_transactions pt ON pt.id = d.transaction_id
         LEFT JOIN users u ON u.id = d.created_by
         WHERE d.id = $1`,
        [id],
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Dispute not found' });
      }
      const row = result.rows[0];
      res.json({
        success: true,
        dispute: { ...row, transaction_amount: row.transaction_amount != null ? parseFloat(row.transaction_amount) : null },
      });
    } catch (error) {
      console.error('Get billing dispute error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Open a billing dispute/chargeback. Independent of refunds - a dispute can
 * exist (and be resolved) without any refund ever being issued.
 */
router.post('/disputes',
  [
    body('organization_id').isUUID().withMessage('organization_id is required'),
    body('transaction_id').isUUID().withMessage('transaction_id is required'),
    body('reason').isString().notEmpty().withMessage('reason is required'),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const { organization_id, transaction_id, reason } = req.body;
      const adminId = (req as any).user.id;

      const txCheck = await query(
        'SELECT id FROM payment_transactions WHERE id = $1 AND organization_id = $2',
        [transaction_id, organization_id],
      );
      if (txCheck.rows.length === 0) {
        return res.status(400).json({ success: false, error: 'Transaction does not belong to this organization' });
      }

      const result = await query(
        `INSERT INTO billing_disputes (organization_id, transaction_id, reason, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [organization_id, transaction_id, reason, adminId],
      );
      const dispute = result.rows[0];

      await logActivity({
        userId: adminId,
        organizationId: organization_id,
        eventType: 'billing.dispute.opened',
        entityType: 'billing_dispute',
        entityId: dispute.id,
        message: `Admin opened a billing dispute: ${reason}`,
        status: 'success',
        metadata: { transaction_id },
      }, req);

      res.status(201).json({ success: true, dispute });
    } catch (error) {
      console.error('Create billing dispute error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Update / resolve a billing dispute
 */
router.put('/disputes/:id',
  [
    param('id').isUUID(),
    body('status').optional().isIn(['open', 'under_review', 'resolved', 'closed']),
    body('resolution_notes').optional().isString(),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ success: false, errors: errors.array() });
      }

      const { id } = req.params;
      const { status, resolution_notes } = req.body;
      const adminId = (req as any).user.id;

      const existing = await query('SELECT * FROM billing_disputes WHERE id = $1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Dispute not found' });
      }
      const current = existing.rows[0];

      const nextStatus = status || current.status;
      const isResolving = ['resolved', 'closed'].includes(nextStatus) && !['resolved', 'closed'].includes(current.status);

      const result = await query(
        `UPDATE billing_disputes
         SET status = $1,
             resolution_notes = COALESCE($2, resolution_notes),
             resolved_at = CASE WHEN $3 THEN now() ELSE resolved_at END
         WHERE id = $4
         RETURNING *`,
        [nextStatus, resolution_notes ?? null, isResolving, id],
      );

      await logActivity({
        userId: adminId,
        organizationId: current.organization_id,
        eventType: 'billing.dispute.updated',
        entityType: 'billing_dispute',
        entityId: id,
        message: `Admin updated billing dispute status to ${nextStatus}`,
        status: 'success',
        metadata: { status: nextStatus, resolution_notes },
      }, req);

      res.json({ success: true, dispute: result.rows[0] });
    } catch (error) {
      console.error('Update billing dispute error:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }
);

/**
 * Per-plan revenue breakdown, sourced from vps_billing_cycles - the only
 * ledger that ties a billed amount back to a specific plan. Reuses the
 * plan-resolution join already established by egressBillingService /
 * billingService (vps_instances.plan_id matches either vps_plans.id or
 * vps_plans.provider_plan_id).
 */
async function fetchPlanRevenueBreakdown(limit = 20): Promise<{ label: string; revenue: number }[]> {
  const result = await query(
    `SELECT COALESCE(vp.name, vi.plan_id, 'Unknown') as label, SUM(vbc.total_amount) as revenue
     FROM vps_billing_cycles vbc
     JOIN vps_instances vi ON vi.id = vbc.vps_instance_id
     LEFT JOIN vps_plans vp ON (vp.id::text = vi.plan_id OR vp.provider_plan_id = vi.plan_id)
     WHERE vbc.status = 'billed'
     GROUP BY COALESCE(vp.name, vi.plan_id, 'Unknown')
     ORDER BY revenue DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((r: any) => ({ label: String(r.label), revenue: parseFloat(r.revenue) }));
}

/**
 * Per-region revenue breakdown. Region lives in vps_instances.configuration
 * (JSONB), not a dedicated column - same lookup pattern egressBillingService
 * already uses for region-scoped egress pricing.
 */
async function fetchRegionRevenueBreakdown(limit = 20): Promise<{ label: string; revenue: number }[]> {
  const result = await query(
    `SELECT COALESCE(vi.configuration->>'region', 'unknown') as label, SUM(vbc.total_amount) as revenue
     FROM vps_billing_cycles vbc
     JOIN vps_instances vi ON vi.id = vbc.vps_instance_id
     WHERE vbc.status = 'billed'
     GROUP BY vi.configuration->>'region'
     ORDER BY revenue DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((r: any) => ({ label: String(r.label), revenue: parseFloat(r.revenue) }));
}

/**
 * Billing analytics: MRR proxy, churn rate, ARPU, and per-plan/per-region
 * revenue breakdown. This platform bills hourly usage rather than fixed
 * subscriptions, so "MRR" here is a trailing-30-day revenue proxy - labeled
 * as such in the response so the frontend doesn't overclaim precision.
 */
router.get('/analytics', async (_req: Request, res: Response) => {
  try {
    const [mrrResult, churnResult, byPlan, byRegion] = await Promise.all([
      query(`
        SELECT COALESCE(SUM(amount), 0) as revenue, COUNT(DISTINCT organization_id) as paying_orgs
        FROM payment_transactions
        WHERE status = 'completed' AND amount > 0 AND payment_method != 'manual_adjustment'
          AND created_at >= NOW() - INTERVAL '30 days'
          AND ${externalCashReceiptSql()}
      `),
      query(`
        WITH prev AS (
          SELECT DISTINCT organization_id FROM payment_transactions
          WHERE status = 'completed' AND amount > 0 AND payment_method != 'manual_adjustment'
            AND created_at >= NOW() - INTERVAL '60 days' AND created_at < NOW() - INTERVAL '30 days'
            AND ${externalCashReceiptSql()}
        ),
        curr AS (
          SELECT DISTINCT organization_id FROM payment_transactions
          WHERE status = 'completed' AND amount > 0 AND payment_method != 'manual_adjustment'
            AND created_at >= NOW() - INTERVAL '30 days'
            AND ${externalCashReceiptSql()}
        )
        SELECT
          (SELECT COUNT(*) FROM prev) as prev_count,
          (SELECT COUNT(*) FROM prev WHERE organization_id NOT IN (SELECT organization_id FROM curr)) as churned_count
      `),
      fetchPlanRevenueBreakdown(),
      fetchRegionRevenueBreakdown(),
    ]);

    const mrr = parseFloat(mrrResult.rows[0]?.revenue || '0');
    const payingOrgs = parseInt(mrrResult.rows[0]?.paying_orgs || '0');
    const arpu = payingOrgs > 0 ? mrr / payingOrgs : 0;

    const prevCount = parseInt(churnResult.rows[0]?.prev_count || '0');
    const churnedCount = parseInt(churnResult.rows[0]?.churned_count || '0');
    const churnRate = prevCount > 0 ? (churnedCount / prevCount) * 100 : 0;

    res.json({
      success: true,
      analytics: {
        mrr,
        mrrLabel: 'Trailing 30-day revenue (MRR proxy - hourly usage billing has no fixed monthly cycle)',
        churnRate,
        arpu,
        payingOrgs,
        byPlan,
        byRegion,
      },
    });
  } catch (error) {
    console.error('Get billing analytics error:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

/**
 * CSV export of billing analytics (monthly revenue trend + per-plan/region
 * breakdown), reusing the sanitizeCsvCell helper proven in admin/activity.ts.
 */
router.get('/analytics/export', async (_req: Request, res: Response) => {
  try {
    const [monthlyResult, byPlan, byRegion] = await Promise.all([
      query(`
        SELECT TO_CHAR(created_at, 'YYYY-MM') as month, SUM(amount) as total
        FROM payment_transactions
        WHERE status = 'completed' AND amount > 0
          AND ${externalCashReceiptSql()}
        GROUP BY month
        ORDER BY month ASC
      `),
      fetchPlanRevenueBreakdown(100),
      fetchRegionRevenueBreakdown(100),
    ]);

    const lines: string[] = ['section,label,revenue'];
    monthlyResult.rows.forEach((r: any) => {
      lines.push(['monthly_revenue', r.month, parseFloat(r.total).toFixed(2)].map(sanitizeCsvCell).join(','));
    });
    byPlan.forEach((r) => {
      lines.push(['revenue_by_plan', r.label, r.revenue.toFixed(2)].map(sanitizeCsvCell).join(','));
    });
    byRegion.forEach((r) => {
      lines.push(['revenue_by_region', r.label, r.revenue.toFixed(2)].map(sanitizeCsvCell).join(','));
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="billing_analytics_export.csv"');
    res.send(lines.join('\n') + '\n');
  } catch (error) {
    console.error('Export billing analytics error:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

export default router;
