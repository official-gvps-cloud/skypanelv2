import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedTransaction, generateInvoiceHTML } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
  generateInvoiceHTML: vi.fn().mockResolvedValue('<html>regenerated</html>'),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

vi.mock('../../api/services/invoiceService.js', () => ({
  InvoiceService: {
    generateInvoiceHTML,
  },
}));

import {
  InvoiceLedgerError,
  addLineItem,
  computeInvoiceTotals,
  deriveInvoiceStatus,
  getInvoice,
  recordPayment,
  removeLineItem,
  roundMoney,
  updateInvoice,
  updateLineItem,
} from '../../api/services/invoiceLedgerService.js';

const queryMock = mockedQuery as Mock;
const transactionMock = mockedTransaction as Mock;

interface DbState {
  invoice: Record<string, unknown> | null;
  lines: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  transactions: Record<string, unknown>[];
  sql: string[];
}

function invoiceRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-09-18T12:00:00.000Z');
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    organization_name: 'Acme',
    invoice_number: 'INV-1001',
    html_content: '<html>receipt</html>',
    data: {
      items: [
        { description: 'VPS hourly', quantity: 2, unitPrice: 1.5, amount: 3 },
      ],
    },
    total_amount: '3.000000',
    currency: 'USD',
    due_date: null,
    status: 'issued',
    tax_rate: '0',
    discount_amount: '0',
    subtotal: '3.000000',
    tax_amount: '0',
    amount_paid: '0',
    notes: null,
    issued_at: now,
    paid_at: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function createDb(state: DbState) {
  let lineSeq = state.lines.length;
  let paySeq = state.payments.length;

  const impl = async (sql: string, params: unknown[] = []) => {
    const text = String(sql).replace(/\s+/g, ' ').trim();
    state.sql.push(text);

    if (text.includes('INSERT INTO billing_invoice_line_items')) {
      lineSeq += 1;
      const row = {
        id: `line-${lineSeq}`,
        invoice_id: params[0],
        organization_id: params[1],
        description: params[2],
        quantity: params[3],
        unit_price: params[4],
        amount: params[5],
        tax: params[6],
        discount: params[7],
        sort_order: params[8],
        created_at: new Date('2026-09-18T12:00:00.000Z'),
        updated_at: new Date('2026-09-18T12:00:00.000Z'),
      };
      state.lines.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (text.includes('UPDATE billing_invoice_line_items')) {
      const itemId = params[0];
      const invoiceId = params[1];
      const orgId = params[2];
      const line = state.lines.find(
        (row) => row.id === itemId && row.invoice_id === invoiceId && row.organization_id === orgId,
      );
      if (!line) return { rows: [], rowCount: 0 };
      line.description = params[3];
      line.quantity = params[4];
      line.unit_price = params[5];
      line.amount = params[6];
      line.tax = params[7];
      line.discount = params[8];
      return { rows: [{ id: line.id }], rowCount: 1 };
    }

    if (text.includes('DELETE FROM billing_invoice_line_items')) {
      const itemId = params[0];
      const invoiceId = params[1];
      const orgId = params[2];
      const index = state.lines.findIndex(
        (row) => row.id === itemId && row.invoice_id === invoiceId && row.organization_id === orgId,
      );
      if (index < 0) return { rows: [], rowCount: 0 };
      const [removed] = state.lines.splice(index, 1);
      return { rows: [{ id: removed.id }], rowCount: 1 };
    }

    if (text.includes('INSERT INTO billing_invoice_payments')) {
      paySeq += 1;
      const row = {
        id: `pay-${paySeq}`,
        invoice_id: params[0],
        organization_id: params[1],
        amount: params[2],
        method: params[3],
        reference: params[4],
        notes: params[5],
        recorded_by: params[6],
        payment_transaction_id: params[7],
        paid_at: params[8],
        created_at: new Date('2026-09-18T12:00:00.000Z'),
      };
      state.payments.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (text.includes('UPDATE billing_invoices')) {
      if (!state.invoice) return { rows: [], rowCount: 0 };
      if (state.invoice.id !== params[0] || state.invoice.organization_id !== params[1]) {
        return { rows: [], rowCount: 0 };
      }
      Object.assign(state.invoice, {
        subtotal: params[2],
        tax_amount: params[3],
        discount_amount: params[4],
        tax_rate: params[5],
        total_amount: params[6],
        amount_paid: params[7],
        status: params[8],
        due_date: params[9],
        notes: params[10],
        issued_at: params[11],
        paid_at: params[12],
        data: typeof params[13] === 'string' ? JSON.parse(params[13] as string) : params[13],
        html_content: params[14],
      });
      return { rows: [state.invoice], rowCount: 1 };
    }

    if (text.includes('FROM payment_transactions')) {
      const id = params[0];
      const orgId = params[1];
      const row = state.transactions.find((txn) => txn.id === id && txn.organization_id === orgId);
      return { rows: row ? [row] : [] };
    }

    if (text.includes('COALESCE(MAX(sort_order)')) {
      const max = state.lines.reduce((acc, row) => Math.max(acc, Number(row.sort_order ?? 0)), -1);
      return { rows: [{ next_order: max + 1 }] };
    }

    if (text.includes('FROM billing_invoice_line_items')) {
      const invoiceId = params[0];
      const orgId = params[1];
      return {
        rows: state.lines.filter(
          (row) => row.invoice_id === invoiceId && row.organization_id === orgId,
        ),
      };
    }

    if (text.includes('FROM billing_invoice_payments')) {
      const invoiceId = params[0];
      const orgId = params[1];
      return {
        rows: state.payments.filter(
          (row) => row.invoice_id === invoiceId && row.organization_id === orgId,
        ),
      };
    }

    if (text.includes('FROM billing_invoices')) {
      if (!state.invoice) return { rows: [] };
      if (params.length >= 2 && params[1] && state.invoice.organization_id !== params[1]) {
        return { rows: [] };
      }
      if (params[0] && state.invoice.id !== params[0]) return { rows: [] };
      return { rows: [state.invoice] };
    }

    throw new Error(`Unexpected SQL: ${text}`);
  };

  queryMock.mockImplementation(impl);
  transactionMock.mockImplementation(async (fn: (client: { query: typeof impl }) => Promise<unknown>) =>
    fn({ query: impl }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  generateInvoiceHTML.mockResolvedValue('<html>regenerated</html>');
});

describe('computeInvoiceTotals', () => {
  it('applies header tax after discounts and adds line tax', () => {
    const totals = computeInvoiceTotals(
      [
        { quantity: 2, unitPrice: 10, tax: 1, discount: 2 },
        { quantity: 1, unitPrice: 5, tax: 0, discount: 0 },
      ],
      10,
      3,
    );
    expect(totals.subtotal).toBe(25);
    expect(totals.lineDiscountTotal).toBe(2);
    expect(totals.discountAmount).toBe(3);
    expect(totals.headerTax).toBe(2);
    expect(totals.taxAmount).toBe(3);
    expect(totals.total).toBe(23);
  });

  it('rounds to six decimals', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    const totals = computeInvoiceTotals(
      [{ quantity: 3, unitPrice: 0.1, tax: 0, discount: 0 }],
      0,
      0,
    );
    expect(totals.total).toBe(0.3);
  });
});

describe('deriveInvoiceStatus', () => {
  const due = new Date('2026-09-01T00:00:00.000Z');
  const now = new Date('2026-09-18T00:00:00.000Z');

  it('keeps cancelled and draft invoices unchanged', () => {
    expect(
      deriveInvoiceStatus({ currentStatus: 'cancelled', total: 10, amountPaid: 10 }),
    ).toBe('cancelled');
    expect(
      deriveInvoiceStatus({ currentStatus: 'draft', total: 10, amountPaid: 0, dueDate: due, now }),
    ).toBe('draft');
  });

  it('marks paid, partial, and overdue from the remaining balance', () => {
    expect(
      deriveInvoiceStatus({ currentStatus: 'issued', total: 10, amountPaid: 10 }),
    ).toBe('paid');
    expect(
      deriveInvoiceStatus({ currentStatus: 'issued', total: 10, amountPaid: 4 }),
    ).toBe('partial');
    expect(
      deriveInvoiceStatus({ currentStatus: 'issued', total: 10, amountPaid: 4, dueDate: due, now }),
    ).toBe('overdue');
    expect(
      deriveInvoiceStatus({ currentStatus: 'issued', total: 10, amountPaid: 0, dueDate: due, now }),
    ).toBe('overdue');
  });
});

describe('invoice ledger service', () => {
  it('hydrates receipt JSON items on first read, scoped by organization', async () => {
    const state: DbState = {
      invoice: invoiceRow(),
      lines: [],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    const invoice = await getInvoice(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    );

    expect(invoice?.lineItems).toHaveLength(1);
    expect(invoice?.lineItems[0].description).toBe('VPS hourly');
    expect(invoice?.lineItems[0].amount).toBe(3);
    expect(state.lines).toHaveLength(1);
    expect(state.sql.some((sql) => sql.includes('organization_id'))).toBe(true);
  });

  it('does not leak invoices across organizations', async () => {
    const state: DbState = {
      invoice: invoiceRow(),
      lines: [],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    const invoice = await getInvoice(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
    );
    expect(invoice).toBeNull();
  });

  it('adds a line item and recomputes tax and total without touching wallets', async () => {
    const state: DbState = {
      invoice: invoiceRow({ data: {} }),
      lines: [],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    const invoice = await addLineItem(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      { description: 'Support hour', quantity: 2, unitPrice: 40, tax: 0, discount: 0 },
    );

    expect(invoice.subtotal).toBe(80);
    expect(invoice.totalAmount).toBe(80);
    expect(invoice.lineItems).toHaveLength(1);
    expect(state.sql.some((sql) => /wallets/i.test(sql))).toBe(false);
    expect(state.sql.some((sql) => /payment_transactions/i.test(sql))).toBe(false);
    expect(generateInvoiceHTML).toHaveBeenCalled();
  });

  it('edits and removes line items using invoice + organization scope', async () => {
    const state: DbState = {
      invoice: invoiceRow({ data: {} }),
      lines: [
        {
          id: 'line-1',
          invoice_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          description: 'Old',
          quantity: 1,
          unit_price: 10,
          amount: 10,
          tax: 0,
          discount: 0,
          sort_order: 0,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    const updated = await updateLineItem(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      'line-1',
      { description: 'Updated', quantity: 3, unitPrice: 10, tax: 1, discount: 2 },
    );
    expect(updated.lineItems[0].description).toBe('Updated');
    expect(updated.subtotal).toBe(30);
    expect(updated.taxAmount).toBe(1);
    expect(updated.totalAmount).toBe(29);

    const removed = await removeLineItem(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      'line-1',
    );
    expect(removed.lineItems).toHaveLength(0);
    expect(removed.totalAmount).toBe(0);
  });

  it('rejects unknown line items that do not belong to the org invoice', async () => {
    const state: DbState = {
      invoice: invoiceRow({ data: {} }),
      lines: [],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    await expect(
      updateLineItem(
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        'missing',
        { description: 'Nope', quantity: 1, unitPrice: 1 },
      ),
    ).rejects.toMatchObject({ code: 'LINE_ITEM_NOT_FOUND', statusCode: 404 });
  });

  it('records payment history without wallet SQL and can mark the invoice paid', async () => {
    const state: DbState = {
      invoice: invoiceRow({
        data: {},
        subtotal: '10',
        total_amount: '10',
        amount_paid: '0',
        status: 'issued',
      }),
      lines: [
        {
          id: 'line-1',
          invoice_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          description: 'Service',
          quantity: 1,
          unit_price: 10,
          amount: 10,
          tax: 0,
          discount: 0,
          sort_order: 0,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    const invoice = await recordPayment(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      { amount: 10, method: 'manual', recordedBy: 'admin-1' },
    );

    expect(invoice.status).toBe('paid');
    expect(invoice.amountPaid).toBe(10);
    expect(invoice.balanceDue).toBe(0);
    expect(invoice.payments).toHaveLength(1);
    expect(state.sql.some((sql) => /wallets/i.test(sql))).toBe(false);
  });

  it('rejects an overpayment and a payment transaction from another org', async () => {
    const state: DbState = {
      invoice: invoiceRow({ data: {}, subtotal: '5', total_amount: '5', amount_paid: '0' }),
      lines: [
        {
          id: 'line-1',
          invoice_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          description: 'Service',
          quantity: 1,
          unit_price: 5,
          amount: 5,
          tax: 0,
          discount: 0,
          sort_order: 0,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ],
      payments: [],
      transactions: [{ id: 'txn-1', organization_id: 'other-org' }],
      sql: [],
    };
    createDb(state);

    await expect(
      recordPayment(
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        { amount: 9, method: 'manual' },
      ),
    ).rejects.toMatchObject({ code: 'PAYMENT_EXCEEDS_BALANCE' });

    await expect(
      recordPayment(
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        { amount: 1, method: 'paypal', paymentTransactionId: 'txn-1' },
      ),
    ).rejects.toMatchObject({ code: 'TRANSACTION_NOT_FOUND' });
  });

  it('applies a tax rate and discount on header update', async () => {
    const state: DbState = {
      invoice: invoiceRow({ data: {}, status: 'issued' }),
      lines: [
        {
          id: 'line-1',
          invoice_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          description: 'Service',
          quantity: 1,
          unit_price: 100,
          amount: 100,
          tax: 0,
          discount: 0,
          sort_order: 0,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    const invoice = await updateInvoice(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      { taxRate: 10, discountAmount: 20, dueDate: new Date('2026-10-01T00:00:00.000Z') },
    );

    expect(invoice.taxRate).toBe(10);
    expect(invoice.discountAmount).toBe(20);
    expect(invoice.subtotal).toBe(100);
    expect(invoice.taxAmount).toBe(8);
    expect(invoice.totalAmount).toBe(88);
  });

  it('refuses mutations on cancelled invoices', async () => {
    const state: DbState = {
      invoice: invoiceRow({ status: 'cancelled', data: {} }),
      lines: [],
      payments: [],
      transactions: [],
      sql: [],
    };
    createDb(state);

    await expect(
      addLineItem(
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        { description: 'Nope', quantity: 1, unitPrice: 1 },
      ),
    ).rejects.toBeInstanceOf(InvoiceLedgerError);
  });
});
