/**
 * Invoice wallet-direction derivation.
 *
 * Stored invoice amounts are non-negative magnitudes (migration 201); the
 * direction — money deducted vs added — must be recoverable at read time for
 * every generation of row:
 *   1. new invoices: data.netDirection + per-item kind
 *   2. legacy rows:  Charge:/Credit:/Adjustment: description prefixes
 *   3. cycle statements (INV-SVC/INV-HOST): prefix-less charge lines
 *   4. shapeless rows: invoice-number prefix fallback, else neutral
 * Also covers the signed formatting used by the PDF/HTML renderers.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/lib/database.js', () => ({
  query: vi.fn(),
  transaction: vi.fn(),
  getDbClient: vi.fn(),
}));

import {
  deriveInvoiceNetDirection,
  formatSignedInvoiceAmount,
  invoiceLineKindOf,
  signedInvoiceLineAmount,
} from '../../api/services/invoiceService.js';

describe('invoiceLineKindOf', () => {
  it('prefers the machine-readable kind field', () => {
    expect(invoiceLineKindOf({ kind: 'credit', description: 'Charge: x' })).toBe('credit');
    expect(invoiceLineKindOf({ kind: 'charge' })).toBe('charge');
    expect(invoiceLineKindOf({ kind: 'adjustment' })).toBe('adjustment');
    expect(invoiceLineKindOf({ kind: 'CREDIT' })).toBe('credit');
  });

  it('falls back to the legacy description prefix', () => {
    expect(invoiceLineKindOf({ description: 'Charge: VPS Hourly' })).toBe('charge');
    expect(invoiceLineKindOf({ description: 'Credit: Crypto wallet credit (PayRam)' })).toBe('credit');
    expect(invoiceLineKindOf({ description: 'Adjustment: admin egress grant' })).toBe('adjustment');
  });

  it('defaults prefix-less lines to charge (cycle statements are charges)', () => {
    expect(invoiceLineKindOf({ description: 'vps-1 - VPS Service (24h)' })).toBe('charge');
    expect(invoiceLineKindOf({})).toBe('charge');
    expect(invoiceLineKindOf(null)).toBe('charge');
  });
});

describe('signedInvoiceLineAmount', () => {
  it('credits positive, charges negative, adjustments zero', () => {
    expect(signedInvoiceLineAmount({ kind: 'credit', amount: 50 })).toBe(50);
    expect(signedInvoiceLineAmount({ kind: 'charge', amount: 12.5 })).toBe(-12.5);
    expect(signedInvoiceLineAmount({ kind: 'adjustment', amount: 0 })).toBe(0);
    expect(signedInvoiceLineAmount({ description: 'Charge: VPS', amount: 3.25 })).toBe(-3.25);
  });

  it('tolerates string/absent amounts and negative input magnitudes', () => {
    expect(signedInvoiceLineAmount({ description: 'Credit: top-up' })).toBe(0);
    expect(signedInvoiceLineAmount({ kind: 'credit', amount: Number.NaN })).toBe(0);
    expect(signedInvoiceLineAmount({ kind: 'charge', amount: -5 })).toBe(-5);
  });
});

describe('deriveInvoiceNetDirection', () => {
  it('returns the stored flag when present', () => {
    expect(deriveInvoiceNetDirection({ netDirection: 'credit' })).toBe('credit');
    expect(deriveInvoiceNetDirection({ netDirection: 'debit' })).toBe('debit');
    expect(deriveInvoiceNetDirection({ netDirection: 'neutral' })).toBe('neutral');
    expect(deriveInvoiceNetDirection({ netDirection: 'DEBIT' })).toBe('debit');
  });

  it('nets item kinds for new invoices without the stored flag', () => {
    expect(
      deriveInvoiceNetDirection({
        items: [
          { kind: 'charge', amount: 10 },
          { kind: 'charge', amount: 5 },
        ],
      }),
    ).toBe('debit');
    expect(
      deriveInvoiceNetDirection({
        items: [
          { kind: 'charge', amount: 10 },
          { kind: 'credit', amount: 40 },
        ],
      }),
    ).toBe('credit');
  });

  it('nets legacy prefix-only rows exactly like new rows', () => {
    expect(
      deriveInvoiceNetDirection({
        items: [
          { description: 'Charge: VPS Hourly', amount: 12.5 },
          { description: 'Charge: Volume Hourly', amount: 3.25 },
        ],
      }),
    ).toBe('debit');
    expect(
      deriveInvoiceNetDirection({
        items: [{ description: 'Credit: Crypto wallet credit (PayRam)', amount: 50 }],
      }),
      'top-up receipts (INV-TXN) resolve to credit',
    ).toBe('credit');
  });

  it('classifies prefix-less cycle lines as charges via the default kind', () => {
    expect(
      deriveInvoiceNetDirection({
        items: [{ description: 'example.com - Pro (monthly hosting)', amount: 12 }],
      }),
    ).toBe('debit');
  });

  it('zero-sum item sets are neutral regardless of prefix', () => {
    expect(
      deriveInvoiceNetDirection({
        items: [
          { description: 'Charge: x', amount: 10 },
          { description: 'Credit: y', amount: 10 },
        ],
      }),
    ).toBe('neutral');
    expect(
      deriveInvoiceNetDirection({ items: [{ description: 'Adjustment: grant', amount: 0 }] }),
    ).toBe('neutral');
  });

  it('falls back to invoice-number prefixes when data has no items', () => {
    // INV-DAILY / INV-SVC / INV-HOST are charge statements by construction.
    expect(deriveInvoiceNetDirection({}, 'INV-DAILY-20261027')).toBe('debit');
    expect(deriveInvoiceNetDirection(null, 'INV-SVC-123')).toBe('debit');
    expect(deriveInvoiceNetDirection(undefined, 'INV-HOST-456')).toBe('debit');
    // INV-TXN receipts can be either direction — unknown stays neutral so the
    // UI renders the magnitude verbatim instead of guessing.
    expect(deriveInvoiceNetDirection({}, 'INV-TXN-789')).toBe('neutral');
    expect(deriveInvoiceNetDirection({}, 'INV-1698123456789')).toBe('neutral');
    expect(deriveInvoiceNetDirection(null, undefined)).toBe('neutral');
  });
});

describe('formatSignedInvoiceAmount (PDF/HTML line + total rendering)', () => {
  it('charges print with a leading minus, credits with a plus', () => {
    expect(formatSignedInvoiceAmount(12.5, 'charge')).toBe('-12.500000');
    expect(formatSignedInvoiceAmount(12.5, 'debit')).toBe('-12.500000');
    expect(formatSignedInvoiceAmount(50, 'credit')).toBe('+50.000000');
  });

  it('adjustments and neutral totals print unsigned', () => {
    expect(formatSignedInvoiceAmount(0, 'adjustment')).toBe('0.000000');
    expect(formatSignedInvoiceAmount(7, 'neutral')).toBe('7.000000');
    expect(formatSignedInvoiceAmount(7, 'adjustment')).toBe('7.000000');
  });

  it('never signs zero and tolerates non-finite input', () => {
    expect(formatSignedInvoiceAmount(0, 'charge')).toBe('0.000000');
    expect(formatSignedInvoiceAmount(-0, 'charge')).toBe('0.000000');
    expect(formatSignedInvoiceAmount(Number.NaN, 'charge')).toBe('0.000000');
  });
});
