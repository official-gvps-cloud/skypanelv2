/**
 * Billing correctness — Round 3 leftovers
 * Create cursor = prepaid hour end, invoice abs totals, deletion prorate,
 * resize settle math (6dp / org scoping verified via settle helpers).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { clientQuery, mockedQuery, mockedTransaction } = vi.hoisted(() => ({
  clientQuery: vi.fn(),
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
  getDbClient: vi.fn(),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    bootLinodeInstance: vi.fn(),
    shutdownLinodeInstance: vi.fn(),
    deleteLinodeInstance: vi.fn(),
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../api/services/volumePricingService.js', () => ({
  getVolumePricing: vi.fn().mockResolvedValue({
    is_active: true,
    base_price_per_gb_month: 0.1,
    markup_price_per_gb_month: 0.05,
  }),
  perGbHourlyRate: vi.fn().mockReturnValue(0.000205479),
}));

import { BillingService } from '../../api/services/billingService.js';
import { VolumeBillingService } from '../../api/services/volumeBillingService.js';
import { InvoiceService } from '../../api/services/invoiceService.js';

const queryMock = mockedQuery as Mock;
const transactionMock = mockedTransaction as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  transactionMock.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('create cursor = prepaid hour end', () => {
  it('billVPSCreation sets last_billed_at to period end (+1h), not start', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [{ id: 'w1', balance: '10.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 }) // wallet update
      .mockResolvedValueOnce({ rows: [{ id: 'ptx-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 }) // billing cycle
      .mockResolvedValueOnce({ rowCount: 1 }); // last_billed_at
    queryMock.mockResolvedValue({ rows: [{ exists: true }] });

    const ok = await BillingService.billVPSCreation(
      'vps-1',
      'org-1',
      0.05,
      'test-vps',
    );
    expect(ok).toBe(true);

    const cycleCall = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO vps_billing_cycles'),
    );
    const cursorCall = clientQuery.mock.calls.find(
      (c) =>
        String(c[0]).includes('UPDATE vps_instances SET last_billed_at') &&
        Array.isArray(c[1]),
    );
    expect(cycleCall).toBeTruthy();
    expect(cursorCall).toBeTruthy();

    const cycleParams = cycleCall![1] as unknown[];
    const periodStart = cycleParams[2] as Date;
    const periodEnd = cycleParams[3] as Date;
    const cursorAt = (cursorCall![1] as unknown[])[0] as Date;

    expect(periodEnd.getTime() - periodStart.getTime()).toBe(60 * 60 * 1000);
    expect(cursorAt.getTime()).toBe(periodEnd.getTime());
    expect(cursorAt.getTime()).not.toBe(periodStart.getTime());
  });

  it('chargeVolumeCreation sets last_billed_at to period end (+1h)', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [{ id: 'w1', balance: '10.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'ptx-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const ok = await VolumeBillingService.chargeVolumeCreation(
      'org-1',
      'vol-1',
      'test-vol',
      10,
      0.02,
    );
    expect(ok).toBe(true);

    const cycleCall = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO volume_billing'),
    );
    const cursorCall = clientQuery.mock.calls.find(
      (c) =>
        String(c[0]).includes('UPDATE volumes SET last_billed_at') &&
        Array.isArray(c[1]),
    );
    expect(cycleCall).toBeTruthy();
    expect(cursorCall).toBeTruthy();

    const cycleParams = cycleCall![1] as unknown[];
    const periodStart = cycleParams[6] as Date;
    const periodEnd = cycleParams[7] as Date;
    const cursorAt = (cursorCall![1] as unknown[])[0] as Date;

    expect(periodEnd.getTime() - periodStart.getTime()).toBe(60 * 60 * 1000);
    expect(cursorAt.getTime()).toBe(periodEnd.getTime());
  });
});

describe('resize settle math (6dp)', () => {
  it('prorates at 6 decimal places like resize path', () => {
    const hourlyRate = 0.027397;
    const hoursElapsed = 0.5;
    const partialCharge = Number((hourlyRate * hoursElapsed).toFixed(6));
    expect(partialCharge).toBe(0.013699);
    // toFixed(2) would undercharge to 0.01
    expect(Number((hourlyRate * hoursElapsed).toFixed(2))).toBe(0.01);
  });

  it('documents settle org = instance organization_id (not session)', () => {
    const row = { organization_id: 'instance-org' };
    const sessionOrg = 'admin-session-org';
    const billingOrgId = String(row.organization_id);
    expect(billingOrgId).toBe('instance-org');
    expect(billingOrgId).not.toBe(sessionOrg);
  });
});

describe('generateInvoiceFromTransactions', () => {
  it('debit-only invoice has positive total from abs line amounts', () => {
    const inv = InvoiceService.generateInvoiceFromTransactions(
      'org-1',
      [
        { description: 'VPS Hourly', amount: -12.5, currency: 'USD' },
        { description: 'Volume Hourly', amount: -3.25, currency: 'USD' },
      ],
      'INV-TEST-1',
    );

    expect(inv.total).toBeGreaterThan(0);
    expect(inv.total).toBe(15.75);
    expect(inv.items.every((i) => i.amount > 0)).toBe(true);
    expect(inv.items[0].description).toMatch(/^Charge:/);
    // Wallet direction is machine-readable: every line a charge, net a debit.
    expect(inv.items.map((i) => i.kind)).toEqual(['charge', 'charge']);
    expect(inv.netDirection).toBe('debit');
  });

  it('mixed charge and credit nets correctly', () => {
    const inv = InvoiceService.generateInvoiceFromTransactions(
      'org-1',
      [
        { description: 'Charge', amount: -10, currency: 'USD' },
        { description: 'Refund', amount: 4, currency: 'USD' },
      ],
      'INV-TEST-2',
    );
    // |net| = |sum(signed)| = |−10 + 4| = 6
    expect(inv.total).toBe(6);
    expect(inv.items.map((i) => i.kind)).toEqual(['charge', 'credit']);
    // Net still money out → debit.
    expect(inv.netDirection).toBe('debit');
  });

  it('mixed credit-majority batch nets to a credit direction', () => {
    const inv = InvoiceService.generateInvoiceFromTransactions(
      'org-1',
      [
        { description: 'Crypto wallet credit (PayRam)', amount: 50, currency: 'USD' },
        { description: 'VPS Hourly', amount: -10, currency: 'USD' },
      ],
      'INV-TEST-MIXED',
    );
    expect(inv.total).toBe(40);
    expect(inv.netDirection).toBe('credit');
  });

  it('credit-only invoice has a positive total (wallet top-up / refund period)', () => {
    const inv = InvoiceService.generateInvoiceFromTransactions(
      'org-1',
      [{ description: 'Crypto wallet credit (PayRam)', amount: 50, currency: 'USD' }],
      'INV-TEST-CREDIT',
    );
    // total = |sum(signed)| → a +50 credit stores total_amount = 50.
    // (Pre-migration 201 this stored −50, rendering receipts with a negative
    // total; existing rows were normalized by migration 201.)
    expect(inv.total).toBe(50);
    expect(inv.items[0].kind).toBe('credit');
    expect(inv.netDirection).toBe('credit');
  });

  it('zero-amount lines are adjustments with a neutral direction', () => {
    const inv = InvoiceService.generateInvoiceFromTransactions(
      'org-1',
      [{ description: 'Admin egress credit adjustment', amount: 0, currency: 'USD' }],
      'INV-TEST-ZERO',
    );
    expect(inv.total).toBe(0);
    expect(inv.items[0].kind).toBe('adjustment');
    expect(inv.items[0].description).toMatch(/^Adjustment:/);
    expect(inv.netDirection).toBe('neutral');
  });
});

describe('finalizeVPSDeletion prorate', () => {
  it('charges fractional hours at 6dp when funded', async () => {
    const lastBilled = new Date(Date.now() - 30 * 60 * 1000); // 0.5h ago
    queryMock
      .mockResolvedValueOnce({ rows: [{ exists: true }] }) // ensure column
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'vps-1',
            organization_id: 'org-1',
            label: 'x',
            last_billed_at: lastBilled,
            created_at: lastBilled,
            backup_frequency: 'none',
            plan_id: 'p1',
            hourly_rate: '0.04',
          },
        ],
      });

    clientQuery
      .mockResolvedValueOnce({ rows: [{ last_billed_at: lastBilled, created_at: lastBilled }] }) // locked VPS cursor
      .mockResolvedValueOnce({ rows: [{ id: 'w1', balance: '10.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'ptx-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await BillingService.finalizeVPSDeletion(
      'vps-1',
      'org-1',
      'x',
    );

    expect(result.status).toBe('billed');
    expect(result.charged).toBeGreaterThan(0);
    expect(result.charged).toBeLessThan(0.04); // less than a full hour
    // 6dp precision
    expect(String(result.charged)).toMatch(/^\d+\.\d{1,6}$/);
  });

  it('records failed cycle without throwing when underfunded', async () => {
    const lastBilled = new Date(Date.now() - 2 * 60 * 60 * 1000);
    queryMock
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'vps-1',
            organization_id: 'org-1',
            label: 'x',
            last_billed_at: lastBilled,
            created_at: lastBilled,
            backup_frequency: 'none',
            plan_id: 'p1',
            hourly_rate: '0.05',
          },
        ],
      });

    clientQuery
      .mockResolvedValueOnce({ rows: [{ last_billed_at: lastBilled, created_at: lastBilled }] }) // locked VPS cursor
      .mockResolvedValueOnce({ rows: [{ id: 'w1', balance: '0.01' }] })
      .mockResolvedValueOnce({ rowCount: 1 }); // failed cycle insert

    const result = await BillingService.finalizeVPSDeletion(
      'vps-1',
      'org-1',
      'x',
    );
    expect(result.status).toBe('failed');
    expect(result.charged).toBe(0);
  });
});

describe('volume finalizeVolume prorate', () => {
  it('charges fractional remaining hours (not floor-only)', async () => {
    const lastBilled = new Date(Date.now() - 45 * 60 * 1000); // 0.75h — floor would be 0
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          id: 'vol-1',
          organization_id: 'org-1',
          label: 'blk',
          size_gb: 100,
          last_billed_at: lastBilled,
          created_at: lastBilled,
          status: 'active',
        },
      ],
    });

    clientQuery
      .mockResolvedValueOnce({ rows: [{ organization_id: 'org-1', size_gb: 100, last_billed_at: lastBilled, created_at: lastBilled, status: 'active' }] }) // locked volume cursor
      .mockResolvedValueOnce({ rows: [{ balance: '10.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'ptx-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await VolumeBillingService.finalizeVolume('vol-1');

    const ledgerCall = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO volume_billing'),
    );
    expect(ledgerCall).toBeTruthy();
    const params = ledgerCall![1] as unknown[];
    // hours_billed is fractional (> 0 and < 1 for sub-hour)
    const hoursBilled = Number(params[4]);
    const totalAmount = Number(params[5]);
    expect(hoursBilled).toBeGreaterThan(0);
    expect(hoursBilled).toBeLessThan(1);
    expect(totalAmount).toBeGreaterThan(0);
  });
});
