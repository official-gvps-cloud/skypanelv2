/**
 * PayRam top-up intent creation — caps, hosted-checkout handoff, failure
 * handling, and stale-intent reconciliation via the status API.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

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

// Post-commit side effects of applyPaymentStatus (receipt invoice + receipt
// email) are their own concern — stub them so this suite stays focused on the
// intent lifecycle and the mocked query queue is not disturbed.
vi.mock('../../api/services/usageStatementService.js', () => ({
  createTransactionReceiptInvoice: vi
    .fn()
    .mockResolvedValue({ ok: false, reason: 'not_found' }),
}));

vi.mock('../../api/services/emailService.js', () => ({
  resolveUserEmailAndName: vi.fn().mockResolvedValue(null),
  sendPaymentReceivedEmail: vi.fn().mockResolvedValue(undefined),
}));

import {
  createTopupIntent,
  getIntentByReference,
  getIntentStatusForOrg,
  validatePayramBaseUrl,
} from '../../api/services/payramService.js';

const transactionMock = mockedTransaction as Mock;

const INTENT_ID = '9f0d1b2c-1111-4222-8333-444455556666';
const REFERENCE_ID = 'payram-ref-1';

const baseParams = {
  organizationId: 'org-1',
  userId: 'user-1',
  email: 'pay@example.com',
  amountUsd: 25,
  description: 'Add $25.00 to wallet',
  ip: '198.51.100.42',
};

const payramCreateOk = {
  ok: true,
  json: async () => ({
    reference_id: REFERENCE_ID,
    url: 'https://payram.example.com/payments?reference_id=payram-ref-1',
    host: 'https://payram.example.com',
  }),
};

beforeEach(() => {
  vi.clearAllMocks();
  clientQuery.mockReset();
  mockedQuery.mockReset();
  transactionMock.mockReset();
  transactionMock.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
  clientQuery.mockResolvedValue({ rows: [{ id: INTENT_ID }] }); // INSERT intent RETURNING id
  mockedQuery.mockResolvedValue({ rows: [] }); // safe default: no rows
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(payramCreateOk));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('validatePayramBaseUrl', () => {
  it('accepts public https URLs', () => {
    expect(validatePayramBaseUrl('https://payram.gvps.cloud').ok).toBe(true);
  });

  it('rejects non-http(s) schemes', () => {
    expect(validatePayramBaseUrl('file:///etc/passwd').ok).toBe(false);
    expect(validatePayramBaseUrl('gopher://x').ok).toBe(false);
  });

  it('rejects localhost, loopback, and private ranges', () => {
    for (const bad of [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://10.1.2.3',
      'http://192.168.1.10',
      'http://172.16.0.5',
      'http://169.254.169.254', // cloud metadata
      'http://[::1]:3000',
    ]) {
      expect(validatePayramBaseUrl(bad).ok).toBe(false);
    }
  });
});

describe('createTopupIntent — caps', () => {
  it('rejects amounts below the configured minimum', async () => {
    const result = await createTopupIntent({ ...baseParams, amountUsd: 3 });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/minimum/i);
  });

  it('rejects amounts above the configured maximum', async () => {
    const result = await createTopupIntent({ ...baseParams, amountUsd: 20000 });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/exceed/i);
  });

  it('caps a first top-up for an org with no completed crypto payment', async () => {
    // No completed payram payment found
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const result = await createTopupIntent({ ...baseParams, amountUsd: 500 });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/first crypto top-up is capped/i);

    const priorSql = String(mockedQuery.mock.calls[0][0]);
    expect(priorSql).toMatch(/payment_provider = 'payram'/);
    expect(priorSql).toMatch(/status = 'completed'/);
  });

  it('allows a large top-up once the org has a completed crypto payment', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ exists: 1 }] });

    const result = await createTopupIntent({ ...baseParams, amountUsd: 500 });
    expect(result.success).toBe(true);
  });
});

describe('createTopupIntent — hosted checkout handoff', () => {
  it('creates the intent, calls PayRam with invoiceID = intent id, and stores the reference', async () => {
    const result = await createTopupIntent(baseParams);

    expect(result.success).toBe(true);
    expect(result.referenceId).toBe(REFERENCE_ID);
    expect(result.checkoutUrl).toMatch(/^https:\/\/payram\.example\.com\//);

    // intent insert
    const insertSql = String(clientQuery.mock.calls[0][0]);
    expect(insertSql).toMatch(/INSERT INTO payram_payment_intents/i);

    // PayRam create call
    const fetchMock = fetch as unknown as Mock;
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://payram.example.com/api/v1/payment');
    expect(init.headers['API-Key']).toBe('test-api-key-0123456789');
    const body = JSON.parse(init.body);
    expect(body.amountInUSD).toBe(25);
    expect(body.customerID).toBe('org-1');
    expect(body.invoiceID).toBe(INTENT_ID);
    // currency/network deliberately omitted — customer picks on the hosted page
    expect(body.currency).toBeUndefined();
    expect(body.network).toBeUndefined();

    // reference stored on the intent
    const updateCall = mockedQuery.mock.calls[0];
    expect(String(updateCall[0])).toMatch(/SET reference_id/i);
    expect(updateCall[1]).toContain(REFERENCE_ID);
  });

  it('stores the PayRam checkout URL on the intent (resume banner source)', async () => {
    await createTopupIntent(baseParams);

    const updateCall = mockedQuery.mock.calls[0];
    expect(String(updateCall[0])).toMatch(/checkout_url = \$3/i);
    expect(updateCall[1][2]).toBe('https://payram.example.com/payments?reference_id=payram-ref-1');
  });

  it('marks the intent cancelled when PayRam rejects the create call', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' }),
    );

    const result = await createTopupIntent(baseParams);

    expect(result.success).toBe(false);
    expect(result.code).toBe('payram_create_failed');

    const cancelUpdate = mockedQuery.mock.calls[0];
    expect(String(cancelUpdate[0])).toMatch(/status = 'cancelled'/);
  });

  it('marks the intent cancelled when PayRam is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));

    const result = await createTopupIntent(baseParams);
    expect(result.success).toBe(false);
    expect(result.code).toBe('payram_create_failed');
  });
});

describe('getIntentStatusForOrg — stale reconciliation', () => {
  it('returns the local intent when it is fresh (no live fetch)', async () => {
    const nowEpoch = Math.floor(Date.now() / 1000);
    mockedQuery.mockResolvedValueOnce({
      rows: [
        {
          id: INTENT_ID,
          reference_id: REFERENCE_ID,
          amount_requested_usd: '25.00',
          status: 'open',
          filled_amount_usd: null,
          currency: null,
          confirmation_current: null,
          confirmation_required: null,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
          credited_at: null,
          created_at: new Date().toISOString(),
          updated_epoch: nowEpoch,
        },
      ],
    });

    const intent = await getIntentStatusForOrg(REFERENCE_ID, 'org-1');
    expect(intent?.id).toBe(INTENT_ID);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reconciles a stale non-terminal intent against the PayRam status API', async () => {
    const staleEpoch = Math.floor(Date.now() / 1000) - 3600;
    const intentRow = {
      id: INTENT_ID,
      reference_id: REFERENCE_ID,
      amount_requested_usd: '25.00',
      status: 'open',
      filled_amount_usd: null,
      currency: null,
      confirmation_current: null,
      confirmation_required: null,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
      credited_at: null,
      created_at: new Date().toISOString(),
      updated_epoch: staleEpoch,
    };

    // First lookup (stale) → reconcile → applyStatus creditable txn → refreshed read
    mockedQuery.mockResolvedValueOnce({ rows: [intentRow] }); // getIntentByReference
    mockedQuery.mockResolvedValueOnce({
      rows: [{ ...intentRow, status: 'filled', credited_at: '2026-10-10T00:00:00Z', updated_epoch: staleEpoch + 5 }],
    }); // post-apply refresh read

    // applyPaymentStatus inside reconciliation — FILLED is creditable, so the
    // full credit sequence runs on the transaction client:
    clientQuery
      .mockResolvedValueOnce({ rows: [intentRow] }) // SELECT intent FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-1', balance: '0.00' }] }) // SELECT wallet FOR UPDATE
      .mockResolvedValueOnce({ rowCount: 1 }) // UPDATE wallets
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'txn-1' }] }) // INSERT payment_transactions (RETURNING id)
      .mockResolvedValueOnce({ rowCount: 1 }); // UPDATE intent credited_at

    // SDK status fetch (used by reconcileFromPayram) — must be a real Response
    // shape: the SDK's error normalizer reads .status/.ok and rejects plain objects.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ paymentState: 'FILLED', amountInUSD: '25', filled_amount_in_usd: '25' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const intent = await getIntentStatusForOrg(REFERENCE_ID, 'org-1');
    expect(intent?.status).toBe('filled');
    expect(intent?.creditedAt).not.toBeNull();
    expect(fetch).toHaveBeenCalled();
  });

  it('scopes lookups to the requesting org', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });
    const intent = await getIntentByReference(REFERENCE_ID, 'org-1');
    expect(intent).toBeNull();
    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toMatch(/organization_id = \$2/);
  });
});

describe('IntentView.checkoutUrl — stored value and pre-migration reconstruction', () => {
  const intentRow = (overrides: Record<string, unknown> = {}) => ({
    id: INTENT_ID,
    reference_id: REFERENCE_ID,
    amount_requested_usd: '25.00',
    status: 'open',
    filled_amount_usd: null,
    currency: null,
    confirmation_current: null,
    confirmation_required: null,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    credited_at: null,
    created_at: new Date().toISOString(),
    updated_epoch: Math.floor(Date.now() / 1000),
    ...overrides,
  });

  it('returns the stored checkout_url verbatim when present', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [intentRow({ checkout_url: 'https://payram.example.com/payments?reference_id=payram-ref-1&host=https://payram.example.com' })],
    });

    const intent = await getIntentByReference(REFERENCE_ID, 'org-1');
    expect(intent?.checkoutUrl).toBe(
      'https://payram.example.com/payments?reference_id=payram-ref-1&host=https://payram.example.com',
    );
  });

  it('reconstructs the URL from PAYRAM_BASE_URL for pre-migration rows (NULL checkout_url)', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [intentRow({ checkout_url: null })] });

    const intent = await getIntentByReference(REFERENCE_ID, 'org-1');
    expect(intent?.checkoutUrl).toBe(
      'https://payram.example.com/payments?reference_id=payram-ref-1&host=https://payram.example.com',
    );
  });

  it('returns null when neither a stored URL nor a reference id exists', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [intentRow({ checkout_url: null, reference_id: null })],
    });

    const intent = await getIntentByReference(REFERENCE_ID, 'org-1');
    expect(intent?.checkoutUrl).toBeNull();
  });
});
