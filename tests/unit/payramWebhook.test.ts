/**
 * PayRam webhook handling — signature verification and credit-exactly-once.
 *
 * The webhook is the source of truth for wallet credits. These suites pin:
 *  - X-Payram-Signature HMAC verification (timing-safe path, legacy API-KEY
 *    fallback, rejects everything else)
 *  - credit at ACTUAL received USD on FILLED / OVER_FILLED
 *  - CANCELLED-with-partial-funds still credits what arrived
 *  - PARTIALLY_FILLED is progress-only (never credits)
 *  - idempotency: credited_at re-check + unique-violation reconciliation
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import crypto from 'crypto';

const { clientQuery, mockedQuery, mockedTransaction } = vi.hoisted(() => ({
  clientQuery: vi.fn(),
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

vi.mock('../../api/config/index.js', () => ({
  config: {
    NODE_ENV: 'test',
    STARTUP_SIDE_EFFECTS_ENABLED: false,
    PAYRAM_BASE_URL: 'https://payram.example.com',
    PAYRAM_API_KEY: 'test-api-key-0123456789',
    PAYRAM_MIN_TOPUP_USD: 5,
    PAYRAM_MAX_TOPUP_USD: 10000,
    PAYRAM_FIRST_TOPUP_MAX_USD: 250,
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}));

import {
  applyPaymentStatus,
  handleWebhookEvent,
  verifyWebhookSignature,
} from '../../api/services/payramService.js';

const transactionMock = mockedTransaction as Mock;

const INTENT_ID = '9f0d1b2c-1111-4222-8333-444455556666';
const ORG_ID = 'org-1';
const REFERENCE_ID = 'payram-ref-1';

const openIntentRow = (overrides: Record<string, unknown> = {}) => ({
  id: INTENT_ID,
  organization_id: ORG_ID,
  user_id: 'user-1',
  reference_id: REFERENCE_ID,
  amount_requested_usd: '25.00',
  status: 'open',
  filled_amount_usd: null,
  credited_at: null,
  ...overrides,
});

const sign = (body: string, key = 'test-api-key-0123456789') =>
  `sha256=${crypto.createHmac('sha256', key).update(body).digest('hex')}`;

beforeEach(() => {
  vi.clearAllMocks();
  clientQuery.mockReset();
  mockedQuery.mockReset();
  transactionMock.mockReset();
  transactionMock.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('verifyWebhookSignature', () => {
  const body = JSON.stringify({ reference_id: REFERENCE_ID, status: 'FILLED' });

  it('accepts a valid X-Payram-Signature HMAC over the raw body', () => {
    expect(verifyWebhookSignature(body, sign(body), undefined)).toBe(true);
  });

  it('rejects a signature computed over different bytes (re-serialized JSON)', () => {
    const reordered = JSON.stringify({ status: 'FILLED', reference_id: REFERENCE_ID });
    expect(verifyWebhookSignature(body, sign(reordered), undefined)).toBe(false);
  });

  it('rejects a signature signed with the wrong key', () => {
    expect(verifyWebhookSignature(body, sign(body, 'other-key'), undefined)).toBe(false);
  });

  it('rejects a non-hex garbage signature without throwing', () => {
    expect(verifyWebhookSignature(body, 'sha256=zzzz', undefined)).toBe(false);
  });

  it('falls back to the legacy API-KEY header when the signature header is absent', () => {
    expect(verifyWebhookSignature(body, undefined, 'test-api-key-0123456789')).toBe(true);
    expect(verifyWebhookSignature(body, undefined, 'wrong-key')).toBe(false);
  });

  it('rejects when neither header is present', () => {
    expect(verifyWebhookSignature(body, undefined, undefined)).toBe(false);
  });
});

describe('applyPaymentStatus — credit exactly once at actual received USD', () => {
  it('credits the wallet with filled_amount_in_usd on FILLED', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] }) // SELECT intent FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '10.00' }] }) // SELECT wallet FOR UPDATE
      .mockResolvedValueOnce({ rowCount: 1 }) // UPDATE wallets
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'txn-1' }] }) // INSERT payment_transactions (RETURNING id)
      .mockResolvedValueOnce({ rowCount: 1 }); // UPDATE intent credited_at

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'FILLED',
      filledAmountUsd: 25,
      currency: 'USDC',
    });

    expect(result.credited).toBe(true);
    expect(result.creditedAmountUsd).toBe(25);

    const intentLockSql = String(clientQuery.mock.calls[0][0]);
    expect(intentLockSql).toMatch(/FROM payram_payment_intents.*FOR UPDATE/i);

    const walletLockSql = String(clientQuery.mock.calls[1][0]);
    expect(walletLockSql).toMatch(/FROM wallets.*FOR UPDATE/i);

    const insertCall = clientQuery.mock.calls.find((c) =>
      /INSERT INTO payment_transactions/i.test(String(c[0])),
    );
    expect(insertCall).toBeDefined();
    const insertSql = String(insertCall![0]);
    expect(insertSql).toMatch(/'payram'/);
    expect(insertCall![1]).toContain(REFERENCE_ID);
    expect(insertCall![1]).toContain(25);

    const creditSql = String(clientQuery.mock.calls[2][0]);
    expect(creditSql).toMatch(/UPDATE wallets SET balance/i);
    const balanceParams = clientQuery.mock.calls[2][1] as unknown[];
    expect(balanceParams[0]).toBeCloseTo(35, 6); // 10.00 + 25
  });

  it('credits the ACTUAL received amount on OVER_FILLED, not the requested', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '0.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'txn-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'OVER_FILLED',
      filledAmountUsd: 30.5,
      requestedAmount: 25,
      currency: 'USDC',
    });

    expect(result.credited).toBe(true);
    expect(result.creditedAmountUsd).toBe(30.5);
    const insertCall = clientQuery.mock.calls.find((c) =>
      /INSERT INTO payment_transactions/i.test(String(c[0])),
    );
    expect(insertCall![1]).toContain(30.5);
  });

  it('credits partial funds when an expired link is CANCELLED with money received', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '5.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'txn-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'CANCELLED',
      filledAmountUsd: 12,
      currency: 'USDC',
    });

    expect(result.credited).toBe(true);
    expect(result.creditedAmountUsd).toBe(12);
  });

  it('does NOT credit on CANCELLED with zero received', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rowCount: 1 }); // UPDATE intent status only

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'CANCELLED',
      filledAmountUsd: 0,
    });

    expect(result.credited).toBeUndefined();
    expect(result.cancelledTransition).toBe(true);
    const allSql = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allSql).not.toMatch(/INSERT INTO payment_transactions/i);
    expect(allSql).not.toMatch(/UPDATE wallets SET balance/i);
  });

  it('treats PARTIALLY_FILLED as progress-only and never credits', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'PARTIALLY_FILLED',
      filledAmountUsd: 10,
      confirmationCurrent: 3,
      confirmationRequired: 12,
    });

    expect(result.credited).toBeUndefined();
    const updateSql = String(clientQuery.mock.calls[1][0]);
    expect(updateSql).toMatch(/UPDATE payram_payment_intents/i);
    expect(updateSql).toMatch(/confirmation_current/i);
    const allSql = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allSql).not.toMatch(/INSERT INTO payment_transactions/i);
  });

  it('is idempotent: an already-credited intent refreshes progress but never re-credits', async () => {
    clientQuery
      .mockResolvedValueOnce({
        rows: [openIntentRow({ credited_at: '2026-10-10T00:00:00Z', status: 'filled' })],
      })
      .mockResolvedValueOnce({ rowCount: 1 }); // progress refresh UPDATE

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'FILLED',
      filledAmountUsd: 25,
    });

    expect(result.alreadyCredited).toBe(true);
    expect(clientQuery).toHaveBeenCalledTimes(2);
    const allSql = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allSql).not.toMatch(/UPDATE wallets SET balance/i);
    expect(allSql).not.toMatch(/INSERT INTO payment_transactions/i);
  });

  it('treats a unique violation on the ledger insert as already credited (concurrent webhook race)', async () => {
    const uniqueViolation = Object.assign(new Error('duplicate key'), { code: '23505' });
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '10.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockRejectedValueOnce(uniqueViolation);

    const result = await applyPaymentStatus(INTENT_ID, {
      status: 'FILLED',
      filledAmountUsd: 25,
    });

    expect(result.alreadyCredited).toBe(true);
  });

  it('returns intentNotFound for an unknown id', async () => {
    clientQuery.mockResolvedValueOnce({ rows: [] });

    const result = await applyPaymentStatus('missing-intent', {
      status: 'FILLED',
      filledAmountUsd: 25,
    });

    expect(result.intentNotFound).toBe(true);
  });
});

describe('handleWebhookEvent — reference resolution', () => {
  it('resolves the intent by reference_id and applies the status', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: INTENT_ID }] });
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '0.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'txn-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await handleWebhookEvent({
      reference_id: REFERENCE_ID,
      invoice_id: INTENT_ID,
      status: 'FILLED',
      amount: '25',
      currency: 'USDC',
      filled_amount_in_usd: '25',
    });

    expect(result.unknownReference).toBeUndefined();
    expect(result.credited).toBe(true);
    expect(mockedQuery.mock.calls[0][1]).toEqual([REFERENCE_ID]);
  });

  it('falls back to invoice_id lookup when reference_id misses', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [] }) // reference_id miss
      .mockResolvedValueOnce({ rows: [{ id: INTENT_ID }] }); // invoice_id (= intent id) hit
    clientQuery
      .mockResolvedValueOnce({ rows: [openIntentRow()] })
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '0.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'txn-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await handleWebhookEvent({
      reference_id: 'never-seen',
      invoice_id: INTENT_ID,
      status: 'FILLED',
      filled_amount_in_usd: '25',
    });

    expect(result.credited).toBe(true);
  });

  it('acknowledges unknown references without throwing', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });

    const result = await handleWebhookEvent({
      reference_id: 'foreign-ref',
      invoice_id: 'not-ours',
      status: 'FILLED',
      filled_amount_in_usd: '25',
    });

    expect(result.unknownReference).toBe(true);
  });
});
