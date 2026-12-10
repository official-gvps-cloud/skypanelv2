/**
 * Invoice amount signage helpers (src/lib/invoiceAmounts.ts).
 *
 * Invoice lines/totals arrive as non-negative magnitudes; these helpers
 * restore the wallet direction (+/-) and map it to theme color classes so
 * deductions render -/red and additions +/green — mirroring the backend
 * derivation covered by tests/unit/invoiceNetDirection.test.ts.
 */
import { describe, expect, it } from 'vitest';

import {
  amountClassName,
  amountSign,
  amountTone,
  lineKindOf,
  netDirectionOf,
  signedAmountText,
  signedLineAmount,
} from '@/lib/invoiceAmounts';

const fmt = (n: number) => `$${n.toFixed(6)}`;

describe('lineKindOf', () => {
  it('prefers the kind field, case-insensitively', () => {
    expect(lineKindOf({ kind: 'charge' })).toBe('charge');
    expect(lineKindOf({ kind: 'credit' })).toBe('credit');
    expect(lineKindOf({ kind: 'adjustment' })).toBe('adjustment');
    expect(lineKindOf({ kind: 'CREDIT' })).toBe('credit');
  });

  it('falls back to the legacy Charge:/Credit:/Adjustment: prefix', () => {
    expect(lineKindOf({ description: 'Charge: VPS Hourly' })).toBe('charge');
    expect(lineKindOf({ description: 'Credit: Crypto wallet credit (PayRam)' })).toBe('credit');
    expect(lineKindOf({ description: 'Adjustment: admin egress grant' })).toBe('adjustment');
  });

  it('defaults to charge (cycle statements are charge documents)', () => {
    expect(lineKindOf({ description: 'vps-1 - VPS Service (24h)' })).toBe('charge');
    expect(lineKindOf({})).toBe('charge');
    expect(lineKindOf(null)).toBe('charge');
  });
});

describe('signedLineAmount', () => {
  it('returns +magnitude for credits, -magnitude for charges, 0 for adjustments', () => {
    expect(signedLineAmount({ kind: 'credit', amount: 50 })).toBe(50);
    expect(signedLineAmount({ kind: 'charge', amount: 12.5 })).toBe(-12.5);
    expect(signedLineAmount({ kind: 'adjustment', amount: 0 })).toBe(0);
    expect(signedLineAmount({ description: 'Charge: VPS', amount: 3.25 })).toBe(-3.25);
    expect(signedLineAmount({})).toBe(0);
  });
});

describe('netDirectionOf', () => {
  it('returns the stored data.netDirection when present', () => {
    expect(netDirectionOf([], 'credit')).toBe('credit');
    expect(netDirectionOf(undefined, 'debit')).toBe('debit');
    expect(netDirectionOf(undefined, 'neutral')).toBe('neutral');
    expect(netDirectionOf(null, 'DEBIT')).toBe('debit');
  });

  it('nets line kinds when the flag is absent (legacy rows)', () => {
    expect(
      netDirectionOf([
        { description: 'Charge: VPS Hourly', amount: 12.5 },
        { description: 'Charge: Volume Hourly', amount: 3.25 },
      ]),
    ).toBe('debit');
    expect(
      netDirectionOf([{ description: 'Credit: top-up', amount: 50 }]),
    ).toBe('credit');
    expect(
      netDirectionOf([
        { description: 'Charge: x', amount: 10 },
        { description: 'Credit: y', amount: 10 },
      ]),
    ).toBe('neutral');
    expect(netDirectionOf([])).toBe('neutral');
  });
});

describe('amountTone', () => {
  it('maps directions to display tones', () => {
    expect(amountTone('credit', 50)).toBe('credit');
    expect(amountTone('debit', 12.5)).toBe('charge');
    expect(amountTone('charge', 12.5)).toBe('charge');
    expect(amountTone('neutral', 5)).toBe('neutral');
  });

  it('zero amounts are always neutral (never a signed zero)', () => {
    expect(amountTone('debit', 0)).toBe('neutral');
    expect(amountTone('credit', 0)).toBe('neutral');
    expect(amountTone('charge', null)).toBe('neutral');
    expect(amountTone('credit', undefined)).toBe('neutral');
    expect(amountTone('debit', Number.NaN)).toBe('neutral');
  });
});

describe('amountClassName / amountSign', () => {
  it('credits green, charges red, neutral foreground', () => {
    expect(amountClassName('credit')).toBe('text-success');
    expect(amountClassName('charge')).toBe('text-destructive');
    expect(amountClassName('neutral')).toBe('text-foreground');
  });

  it('signs match the tone, neutral carries none', () => {
    expect(amountSign('credit')).toBe('+');
    expect(amountSign('charge')).toBe('-');
    expect(amountSign('neutral')).toBe('');
  });
});

describe('signedAmountText (what the invoice cells render)', () => {
  it('prefixes the formatted magnitude with the tone sign', () => {
    expect(signedAmountText(12.5, 'charge', fmt)).toBe('-$12.500000');
    expect(signedAmountText(50, 'credit', fmt)).toBe('+$50.000000');
    expect(signedAmountText(0.0000001, 'credit', fmt)).toBe('+$0.000000');
  });

  it('neutral amounts render verbatim with no sign', () => {
    expect(signedAmountText(7, 'neutral', fmt)).toBe('$7.000000');
    expect(signedAmountText(0, 'charge', fmt)).toBe('$0.000000');
    expect(signedAmountText(null, 'neutral', fmt)).toBe('$0.000000');
  });

  it('absolutizes the input so signed ledgers never double-sign', () => {
    expect(signedAmountText(-12.5, 'charge', fmt)).toBe('-$12.500000');
    expect(signedAmountText(50, 'credit', fmt)).toBe('+$50.000000');
  });
});
