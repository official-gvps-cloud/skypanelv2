/**
 * Route-level double-invoicing guards on /api/invoices.
 *
 * POST /from-transaction/:transactionId must 409 (code
 * transaction_already_invoiced) when the debit is already covered by a
 * receipt — including LEGACY receipts written before coverage markers
 * existed, which are recognizable only by their deterministic description
 * window — and must not call InvoiceService.createInvoice in that case.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { mockedQuery, createInvoice } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  createInvoice: vi.fn().mockResolvedValue('inv-new-1'),
}));

const clientQuery = vi.fn();

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockedQuery(...args),
  transaction: async (fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: clientQuery }),
}));

vi.mock('../../api/services/invoiceService.js', () => ({
  InvoiceService: {
    generateInvoiceFromTransactions: vi.fn(() => ({
      title: 'Billing Statement',
      description: 'Payment transactions from 2026-09-20T10:00:00.000Z to 2026-09-20T10:00:00.000Z',
      status: 'issued',
      total: 2.5,
      currency: 'USD',
      items: [],
      walletBalanceBefore: null,
      walletBalanceAfter: null,
    })),
    generateInvoiceHTML: vi.fn().mockResolvedValue('<html>receipt</html>'),
    createInvoice,
  },
}));

vi.mock('../../api/services/themeService.js', () => ({
  themeService: { getThemeConfig: vi.fn().mockResolvedValue({}) },
  resolveThemePalette: vi.fn().mockReturnValue({}),
}));

vi.mock('../../api/services/walletService.js', () => ({
  getWalletTransactions: vi.fn(),
}));

vi.mock('../../api/services/egressBillingService.js', () => ({
  EgressBillingService: { listInvoiceItemsForPeriod: vi.fn() },
}));

vi.mock('../../api/services/roles.js', () => ({
  RoleService: { checkPermission: vi.fn().mockResolvedValue(true) },
}));

vi.mock('../../api/middleware/auth.js', async () => {
  const actual = await vi.importActual<typeof import('../../api/middleware/auth.js')>(
    '../../api/middleware/auth.js',
  );
  return {
    ...actual,
    authenticateToken: (req: any, res: any, next: () => void) => {
      const header = req.headers?.authorization;
      if (!header || !String(header).startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access token required' });
      }
      req.user = {
        id: '11111111-1111-1111-1111-111111111111',
        organizationId: '22222222-2222-2222-2222-222222222222',
        role: 'user',
      };
      next();
    },
  };
});

import invoiceRoutes from '../../api/routes/invoices.js';

const TRANSACTION_ID = '33333333-3333-4333-8333-333333333333';
const ORGANIZATION_ID = '22222222-2222-2222-2222-222222222222';
const TRANSACTION_CREATED_AT = new Date('2026-09-20T10:00:00.000Z');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/invoices', invoiceRoutes);
  return app;
}

function postFromTransaction() {
  return request(buildApp())
    .post(`/api/invoices/from-transaction/${TRANSACTION_ID}`)
    .set('Authorization', 'Bearer test-jwt');
}

describe('POST /api/invoices/from-transaction/:transactionId — double-invoicing guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createInvoice.mockResolvedValue('inv-new-1');

    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM payment_transactions')) {
        return {
          rows: [
            {
              id: TRANSACTION_ID,
              organization_id: ORGANIZATION_ID,
              amount: '-2.5',
              currency: 'USD',
              description: 'VPS Hourly Billing - web-1 (1h)',
              status: 'completed',
              metadata: null,
              created_at: TRANSACTION_CREATED_AT,
            },
          ],
        };
      }
      if (sql.includes('FROM users')) {
        return { rows: [{ name: 'Owner', email: 'owner@example.com' }] };
      }
      return { rows: [] };
    });

    clientQuery.mockReset();
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_advisory_xact_lock')) {
        return { rows: [] };
      }
      if (sql.includes('FROM billing_invoices')) {
        return { rows: [] };
      }
      return { rows: [] };
    });
  });

  it('409s with transaction_already_invoiced when a receipt names the transaction', async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM billing_invoices')) {
        return {
          rows: [
            {
              data: { sourceType: 'transaction', sourceTransactionId: TRANSACTION_ID },
              created_at: new Date('2026-09-20T10:05:00.000Z'),
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await postFromTransaction().expect(409);

    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('transaction_already_invoiced');
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('409s when only a legacy marker-less receipt covers the transaction', async () => {
    // Pre-marker receipts carry no transaction ids — the guard must still
    // recognize the deterministic description window and refuse to invoice.
    clientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM billing_invoices')) {
        return {
          rows: [
            {
              data: {
                title: 'Billing Statement',
                description:
                  'Payment transactions from 2026-09-20T10:00:00.000Z to 2026-09-20T10:00:00.000Z',
              },
              created_at: new Date('2026-09-20T10:05:00.000Z'),
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await postFromTransaction().expect(409);

    expect(res.body.code).toBe('transaction_already_invoiced');
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('creates the receipt when nothing covers the transaction', async () => {
    const res = await postFromTransaction().expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.invoiceId).toBe('inv-new-1');
    expect(createInvoice).toHaveBeenCalledTimes(1);
    expect(createInvoice.mock.calls[0][3]).toMatchObject({
      sourceTransactionId: TRANSACTION_ID,
    });
  });

  it('404s when the transaction does not exist in the organization', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM payment_transactions')) return { rows: [] };
      return { rows: [] };
    });

    await postFromTransaction().expect(404);
    expect(createInvoice).not.toHaveBeenCalled();
  });
});
