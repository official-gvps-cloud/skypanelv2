/**
 * InvoiceService.listInvoices — org scoping, NULL-sentinel filter params,
 * row mapping (totals pass through verbatim, sign included), and the
 * swallow-errors-to-[] behavior the customer /billing invoices tab relies on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedTransaction } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
  getDbClient: vi.fn(),
}));

import {
  INVOICE_LIST_FILTER_PARAM_COUNT,
  INVOICE_TYPE_PREFIXES,
  InvoiceService,
  buildInvoiceListFilterParams,
  type InvoiceListFilters,
} from '../../api/services/invoiceService.js';

const queryMock = mockedQuery as Mock;

function listRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'inv-1',
    organization_id: 'org-1',
    organization_name: 'Acme',
    invoice_number: 'INV-DAILY-1728000000000-abcd1234',
    total_amount: '-7.5000',
    currency: 'USD',
    due_date: null,
    status: 'paid',
    amount_paid: null,
    created_at: new Date('2026-10-03T00:05:00.000Z'),
    ...overrides,
  };
}

function listCalls(): Array<{ sql: string; params: unknown[] }> {
  return queryMock.mock.calls
    .map(([sql, params]) => ({ sql: String(sql), params: (params ?? []) as unknown[] }))
    .filter((call) => call.sql.includes('FROM billing_invoices bi'));
}

beforeEach(() => {
  vi.clearAllMocks();
  queryMock.mockResolvedValue({ rows: [] });
});

describe('buildInvoiceListFilterParams', () => {
  it('returns six null sentinels when no filters are given', () => {
    expect(buildInvoiceListFilterParams(undefined)).toEqual([null, null, null, null, null, null]);
    expect(buildInvoiceListFilterParams({})).toEqual([null, null, null, null, null, null]);
  });

  it('binds the status filter into slot 0, normalized to lowercase', () => {
    expect(buildInvoiceListFilterParams({ status: 'OVERDUE ' })).toEqual([
      'overdue',
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it.each([
    ['daily', 'INV-DAILY-%'],
    ['hosting', 'INV-HOST-%'],
    ['transaction', 'INV-TXN-%'],
    ['service', 'INV-SVC-%'],
  ])('binds the %s LIKE prefix into slot 1', (type, prefix) => {
    expect(buildInvoiceListFilterParams({ type })).toEqual([null, prefix, null, null, null, null]);
  });

  it('binds the four NOT LIKE prefixes for the other complement', () => {
    expect(buildInvoiceListFilterParams({ type: 'other' })).toEqual([
      null,
      null,
      INVOICE_TYPE_PREFIXES.daily,
      INVOICE_TYPE_PREFIXES.hosting,
      INVOICE_TYPE_PREFIXES.transaction,
      INVOICE_TYPE_PREFIXES.service,
    ]);
  });

  it('combines status and type in fixed slots at the fixed count', () => {
    const params = buildInvoiceListFilterParams({ status: 'paid', type: 'daily' });
    expect(params).toEqual(['paid', 'INV-DAILY-%', null, null, null, null]);
    expect(params).toHaveLength(INVOICE_LIST_FILTER_PARAM_COUNT);
  });

  it('treats an unrecognized type as no type filter', () => {
    expect(
      buildInvoiceListFilterParams({ type: 'garbage' as InvoiceListFilters['type'] }),
    ).toEqual([null, null, null, null, null, null]);
  });
});

describe('InvoiceService.listInvoices', () => {
  it('always scopes by organization_id and uses the static NULL-sentinel filter SQL', async () => {
    await InvoiceService.listInvoices('org-1', 25, 50);

    const call = listCalls()[0];
    expect(call).toBeDefined();
    expect(call.params[0]).toBe('org-1');
    expect(call.sql).toContain('WHERE bi.organization_id = $1');
    expect(call.sql).toContain('ORDER BY bi.created_at DESC');
    expect(call.sql).toContain('LIMIT $8 OFFSET $9');
    // Six optional filter slots, each a NULL-sentinel bound parameter — the
    // SQL text itself is a constant (no composition of user input).
    for (const slot of [2, 3, 4, 5, 6, 7]) {
      expect(call.sql).toContain(`$${slot}::text IS NULL OR`);
    }
    expect(call.params.slice(1, 7)).toEqual([null, null, null, null, null, null]);
    expect(call.params.slice(7)).toEqual([25, 50]);
  });

  it('passes filters as bound parameters in the fixed slots', async () => {
    await InvoiceService.listInvoices('org-1', 50, 0, { status: 'issued', type: 'other' });

    const call = listCalls()[0];
    expect(call.params).toEqual([
      'org-1',
      'issued',
      null,
      INVOICE_TYPE_PREFIXES.daily,
      INVOICE_TYPE_PREFIXES.hosting,
      INVOICE_TYPE_PREFIXES.transaction,
      INVOICE_TYPE_PREFIXES.service,
      50,
      0,
    ]);
  });

  it('maps rows preserving stored totals verbatim and the amountPaid/status fallbacks', async () => {
    queryMock.mockResolvedValue({
      rows: [
        listRow(),
        listRow({
          id: 'inv-2',
          invoice_number: 'INV-TXN-1728000000000',
          total_amount: '12.5000',
          amount_paid: '3.2500',
          status: null,
          due_date: new Date('2026-10-10T00:00:00.000Z'),
        }),
      ],
    });

    const invoices = await InvoiceService.listInvoices('org-1');

    expect(invoices).toHaveLength(2);
    expect(invoices[0]).toMatchObject({
      id: 'inv-1',
      organizationId: 'org-1',
      organizationName: 'Acme',
      invoiceNumber: 'INV-DAILY-1728000000000-abcd1234',
      totalAmount: -7.5, // stored value passes through with its sign
      currency: 'USD',
      dueDate: null,
      status: 'paid',
      amountPaid: -7.5, // fallback mirrors the pre-change behavior
      createdAt: new Date('2026-10-03T00:05:00.000Z'),
    });
    expect(invoices[1]).toMatchObject({
      totalAmount: 12.5,
      amountPaid: 3.25,
      status: 'paid', // null status falls back to 'paid'
      dueDate: new Date('2026-10-10T00:00:00.000Z'),
    });
  });

  it('still swallows DB failures into an empty list', async () => {
    queryMock.mockRejectedValueOnce(new Error('connection refused'));

    await expect(InvoiceService.listInvoices('org-1')).resolves.toEqual([]);
  });
});
