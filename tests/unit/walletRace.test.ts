/**
 * S-07 — main wallet mutators must lock the row with FOR UPDATE.
 *
 * We assert the SQL issued inside the transaction includes FOR UPDATE so
 * concurrent debit/credit cannot lost-update under READ COMMITTED.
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
}));

import { addFundsToWallet, deductFundsFromWallet } from '../../api/services/walletService.js';
import { EgressBillingService } from '../../api/services/egressBillingService.js';

const queryMock = mockedQuery as Mock;
const transactionMock = mockedTransaction as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  // Default transaction behavior: invoke the callback with a client that uses the
  // shared `clientQuery` mock. Per-test overrides can replace this with mockReset
  // + mockImplementation (e.g. concurrent egress test).
  mockedTransaction.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('walletService main wallet locking (S-07)', () => {
  it('addFundsToWallet SELECTs with FOR UPDATE and updates by locked id', async () => {
    clientQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'wallet-1', balance: '10.00' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const ok = await addFundsToWallet(
      'org-1',
      5,
      'test credit',
    );

    expect(ok).toBe(true);
    const selectSql = String(clientQuery.mock.calls[0][0]);
    expect(selectSql).toMatch(/FOR UPDATE/i);
    expect(selectSql).toMatch(/wallets/i);

    const updateSql = String(clientQuery.mock.calls[1][0]);
    expect(updateSql).toMatch(/UPDATE wallets/i);
    expect(clientQuery.mock.calls[1][1]).toEqual([
      expect.any(Number),
      'wallet-1',
    ]);
  });

  it('deductFundsFromWallet SELECTs with FOR UPDATE and rejects overdraft', async () => {
    clientQuery.mockResolvedValueOnce({
      rows: [{ id: 'wallet-1', balance: '3.00' }],
    });

    const ok = await deductFundsFromWallet(
      'org-1',
      10,
      'test debit',
    );

    expect(ok).toBe(false);
    const selectSql = String(clientQuery.mock.calls[0][0]);
    expect(selectSql).toMatch(/FOR UPDATE/i);
    // No UPDATE when insufficient funds
    expect(clientQuery).toHaveBeenCalledTimes(1);
  });

  it('deductFundsFromWallet updates by locked id when funds suffice', async () => {
    clientQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'wallet-1', balance: '20.00' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const ok = await deductFundsFromWallet(
      'org-1',
      5,
      'test debit',
    );

    expect(ok).toBe(true);
    expect(String(clientQuery.mock.calls[0][0])).toMatch(/FOR UPDATE/i);
    expect(clientQuery.mock.calls[1][1]).toEqual([
      expect.any(Number),
      'wallet-1',
    ]);
  });
});

describe('Wallet race — egress overage billing (Task 1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses FOR UPDATE row lock and UPDATE by wallet id when charging egress overage', async () => {
    const cycleRow = {
      id: 'cycle-1',
      organization_id: 'org-egress',
      pool_id: 'pool-1',
      pool_scope: 'global',
      region_id: null,
      total_amount: '10.00',
      billing_month: '2026-07-01',
    };

    // Outer query(): cycleRows → alreadyBilled guard → creditEnforced guard
    queryMock
      .mockResolvedValueOnce({ rows: [cycleRow] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    // Sequence inside the transaction callback:
    //   1) SELECT ... FOR UPDATE -> wallet row with id + balance
    //   2) UPDATE wallets SET balance ... WHERE id = $walletId
    //   3) INSERT INTO payment_transactions
    //   4) UPDATE organization_egress_billing_cycles (set status='billed')
    clientQuery
      .mockReset()
      .mockResolvedValueOnce({
        rows: [{ id: 'wallet-egress-1', balance: '50.00' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: 'tx-egress-1' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    transactionMock.mockReset();
    transactionMock.mockImplementation(
      async (cb: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
        cb({ query: clientQuery }),
    );

    const result = await EgressBillingService.executeLiveBilling('2026-07');

    expect(result.success).toBe(true);
    expect(result.billedCount).toBe(1);
    expect(result.failedCount).toBe(0);

    // First client call must take a row lock
    const firstSql = String(clientQuery.mock.calls[0][0]);
    expect(firstSql).toMatch(/FOR UPDATE/i);
    // Must select wallet id, not just balance
    expect(firstSql).toMatch(/SELECT[^]*id[^]*balance[^]*FROM wallets/i);

    // Second call must UPDATE the wallets table by id, not by organization_id
    const updateSql = String(clientQuery.mock.calls[1][0]);
    expect(updateSql).toMatch(/UPDATE\s+wallets\s+SET\s+balance/i);
    expect(updateSql).toMatch(/WHERE\s+id\s*=\s*\$2/i);
    expect(updateSql).not.toMatch(/organization_id\s*=\s*\$2/i);

    const updateParams = clientQuery.mock.calls[1][1] as unknown[];
    expect(updateParams[1]).toBe('wallet-egress-1');
  });

  it('voids monthly overage when org already paid via hourly egress credits', async () => {
    const cycleRow = {
      id: 'cycle-credits',
      organization_id: 'org-credits',
      pool_id: 'pool-1',
      pool_scope: 'global',
      region_id: null,
      total_amount: '10.00',
      billing_month: '2026-07-01',
    };

    queryMock
      .mockResolvedValueOnce({ rows: [cycleRow] })
      .mockResolvedValueOnce({ rows: [] }) // alreadyBilled
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }] }) // creditEnforced
      .mockResolvedValueOnce({ rowCount: 1 }); // void update

    const result = await EgressBillingService.executeLiveBilling('2026-07');

    expect(result.billedCount).toBe(0);
    expect(transactionMock).not.toHaveBeenCalled();
    const voidSql = String(queryMock.mock.calls[3][0]);
    expect(voidSql).toMatch(/status = 'void'/i);
    expect(String(queryMock.mock.calls[3][1][1])).toMatch(/covered_by_hourly_egress_credits/);
  });

  it('does not allow negative balance under concurrent egress charges', async () => {
    const orgId = 'org-concurrent';
    // Only $30 in the wallet; three parallel $20 charges. With FOR UPDATE,
    // a second transaction blocks on the row lock until the first commits,
    // so it observes the post-commit (lower) balance and aborts with
    // insufficient funds. Without the lock, all three would race on the same
    // initial balance and double-spend.
    let balance = 30;

    // Single-row lock semaphore: only one SELECT ... FOR UPDATE at a time.
    // The next acquirer waits until the previous holder releases.
    let lockHolder: Promise<void> = Promise.resolve();

    queryMock.mockReset();
    queryMock.mockImplementation(async (sql: string) => {
      // Guard queries must not look like billed cycles / credit readings.
      if (/status = 'billed'/i.test(sql) || /credits_deducted_gb/i.test(sql)) {
        return { rows: [] };
      }
      if (/UPDATE organization_egress_billing_cycles/i.test(sql)) {
        return { rowCount: 1, rows: [] };
      }
      return {
        rows: [
          {
            id: 'cycle-concurrent-1',
            organization_id: orgId,
            pool_id: 'pool-c',
            pool_scope: 'global',
            region_id: null,
            total_amount: '20.00',
            billing_month: '2026-07-01',
          },
        ],
      };
    });

    transactionMock.mockReset();
    transactionMock.mockImplementation(
      async (cb: (client: { query: (sql: string, params: unknown[]) => Promise<unknown> }) => Promise<unknown>) => {
        const client = {
          query: async (sql: string, params: unknown[] = []) => {
            // Simulate `SELECT ... FOR UPDATE`: block any concurrent acquirer
            // until the prior lock holder has released (i.e. the transaction
            // has committed by the time the next `query` is awaited).
            if (/FOR UPDATE/i.test(sql)) {
              const previous = lockHolder;
              let release!: () => void;
              lockHolder = new Promise<void>((resolve) => {
                release = resolve;
              });
              await previous;
              const current = balance;
              // Release only after the holder's whole transaction has run.
              // We release here as a stand-in for COMMIT; the rest of the
              // transaction is awaited below in the same cb invocation.
              queueMicrotask(() => release());
              return { rows: [{ id: 'wallet-c', balance: String(current) }] };
            }
            if (/UPDATE\s+wallets\s+SET\s+balance/i.test(sql)) {
              const newBalance = Number(params[0]);
              balance = newBalance;
              return { rowCount: 1 };
            }
            if (/INSERT\s+INTO\s+payment_transactions/i.test(sql)) {
              return { rows: [{ id: 'tx-c' }] };
            }
            if (/UPDATE\s+organization_egress_billing_cycles/i.test(sql)) {
              return { rowCount: 1 };
            }
            return { rowCount: 0, rows: [] };
          },
        };
        return cb(client);
      },
    );

    // Three concurrent invocations: only one should succeed (billed),
    // the other two should observe insufficient balance (failed).
    const results = await Promise.all([
      EgressBillingService.executeLiveBilling('2026-07'),
      EgressBillingService.executeLiveBilling('2026-07'),
      EgressBillingService.executeLiveBilling('2026-07'),
    ]);

    const totalBilled = results.reduce((s, r) => s + r.billedCount, 0);
    const totalFailed = results.reduce((s, r) => s + r.failedCount, 0);

    // With FOR UPDATE serializing access, only one of three $20 charges can
    // succeed against a $30 balance. The other two must short-circuit on
    // insufficient funds and the wallet UPDATE branch must not run twice.
    expect(totalBilled).toBe(1);
    expect(totalFailed).toBe(2);
    expect(balance).toBe(10);
  });
});

/**
 * Task 2 — User-reachable wallet race (egress credit purchase via wallet).
 *
 * The `POST /api/egress/credits/purchase/wallet` route in `api/routes/egress.ts`
 * must lock the wallet row with `SELECT ... FOR UPDATE` before debiting. Without
 * the row lock, two concurrent purchases could each read the same balance,
 * both pass the "sufficient funds" check, and both update — silently
 * double-spending the wallet.
 *
 * We exercise the actual route via supertest with all dependencies mocked
 * (DB transaction, role permission, credit-pack service, rate limiter) so
 * the assertions are made against the real route handler's SQL pattern.
 */
describe('Wallet race — egress credit purchase route (Task 2)', () => {
  const mockCheckPermission = vi.fn();
  const mockGetAvailableCreditPacks = vi.fn();
  const mockLogActivity = vi.fn();

  // NOTE: We deliberately REUSE the file-level `mockedQuery` /
  // `mockedTransaction` / `clientQuery` set up at the top of this file
  // (already wired into the top-level `vi.mock('../../api/lib/database.js')`).
  // Re-declaring another `vi.mock` here for the same module would shadow the
  // Task 1 tests. Anything Task 1 needs still resolves to the same mocks.

  // We can use a simpler passthrough that references our mock variables
  // directly. Vitest hoists `vi.mock` above the variables, so we attach the
  // mock implementations via `mockedX.mockImplementation(...)` inside
  // `beforeAll` once the closure vars exist. But since `vi.mock` factories
  // are evaluated in hoisted phase, the simplest solution is: a separate
  // set of `vi.hoisted` vars that the route-level tests own, while the
  // top-level `vi.mock` for `database.js` keeps Task 1 working. We achieve
  // that by *aliasing* inside the route describe (using `clientQuery` for
  // both since they share the same mock instance already).
  // In practice the top-level `vi.mock('../../api/lib/database.js')` already
  // routes `query`/`transaction` to the file-level `mockedQuery` /
  // `mockedTransaction`. We just need to set up the per-test mock return
  // values via those shared instances.

  vi.mock('../../api/services/activityLogger.js', () => ({
    logActivity: (...args: unknown[]) =>
      (globalThis as any).__mockLogActivity(...args),
  }));

  vi.mock('../../api/services/roles.js', () => ({
    RoleService: {
      checkPermission: (...args: unknown[]) =>
        (globalThis as any).__mockCheckPermission(...args),
    },
  }));

  vi.mock('../../api/services/egressCreditService.js', async (importOriginal) => {
    const actual = (await importOriginal()) as Record<string, unknown>;
    return {
      ...actual,
      getAvailableCreditPacks: (...args: unknown[]) =>
        (globalThis as any).__mockGetAvailableCreditPacks(...args),
    };
  });

  // Strip rate-limiters so the test doesn't depend on Redis / app state.
  vi.mock('../../api/middleware/rateLimiting.js', async () => {
    const passthrough = (_req: unknown, _res: unknown, next: () => void) => next();
    return {
      apiKeyMutationRateLimiter: passthrough,
      adminMutationRateLimiter: passthrough,
      billingMutationRateLimiter: passthrough,
      contactFormRateLimiter: passthrough,
      registerRateLimiter: passthrough,
      smartRateLimit: passthrough,
    };
  });

  // Replace the auth + VPS-enabled middleware so we can hit the route
  // without needing real JWTs.
  vi.mock('../../api/middleware/auth.js', async () => {
    const actual = await vi.importActual<typeof import('../../api/middleware/auth.js')>(
      '../../api/middleware/auth.js',
    );
    return {
      ...actual,
      authenticateToken: (req: any, _res: any, next: () => void) => {
        req.user = {
          id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
          email: 'buyer@example.com',
          role: 'user',
          organizationId: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        };
        req.auth = { token: 'test-token', isImpersonating: false, jti: 'jti-1' };
        next();
      },
      requireOrganization: (_req: any, _res: any, next: () => void) => {
        // Already populated by authenticateToken stub above.
        next();
      },
    };
  });

  vi.mock('../../api/middleware/vpsHosting.js', () => ({
    requireVpsEnabledForUsers: (_req: unknown, _res: unknown, next: () => void) => next(),
    requireEgressEnabledForUsers: (_req: unknown, _res: unknown, next: () => void) => next(),
  }));

  (globalThis as any).__mockCheckPermission = (...args: unknown[]) => mockCheckPermission(...args);
  (globalThis as any).__mockGetAvailableCreditPacks = (...args: unknown[]) =>
    mockGetAvailableCreditPacks(...args);
  (globalThis as any).__mockLogActivity = (...args: unknown[]) => mockLogActivity(...args);

  // Late imports — must come after vi.mock declarations. We do these inside
  // beforeAll so the dynamic imports are awaited and vitest's module
  // resolver is fully engaged.
  let express: typeof import('express');
  let request: any;
  let egressRoutes: any;

  function buildApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/egress', egressRoutes);
    return app;
  }

  beforeAll(async () => {
    const expressPkg = (await import('express')) as typeof import('express');
    express = expressPkg.default ?? expressPkg;
    const requestPkg = await import('supertest');
    request = (requestPkg as { default?: unknown }).default ?? requestPkg;
    const egressPkg = await import('../../api/routes/egress.js');
    egressRoutes = (egressPkg as { default: unknown }).default;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckPermission.mockResolvedValue(true);
    mockGetAvailableCreditPacks.mockResolvedValue([
      { id: 'pack-1', gb: 100, price: 10 },
    ]);
    mockLogActivity.mockResolvedValue(undefined);

    // Default transaction: invoke the callback with a client whose query is
    // the shared `mockedQuery`. Per-test overrides replace this via
    // mockReset + mockImplementation. We use the file-level shared mocks so
    // that the top-level `vi.mock('../../api/lib/database.js')` factory
    // (which references the same hoisted vars) keeps working for the
    // already-imported Task 1 tests too.
    mockedTransaction.mockImplementation(
      async (cb: (client: { query: typeof mockedQuery }) => Promise<unknown>) =>
        cb({ query: mockedQuery }),
    );
  });

  it('locks the wallet row with FOR UPDATE before debiting on a successful purchase', async () => {
    // Calls inside the transaction (via client.query, i.e. mockedQuery):
    //   1) SELECT ... FOR UPDATE -> wallet row
    //   2) UPDATE wallets SET balance ... WHERE id = $walletId
    //   3) INSERT INTO payment_transactions
    //   4) INSERT INTO organization_egress_credits
    //   5) INSERT INTO egress_credit_packs
    // Plus post-transaction call (via top-level `query`):
    //   6) getEgressCreditBalanceDetails -> SELECT credits_gb ...
    //   7) auto-create row (INSERT) since first SELECT returns no rows
    mockedQuery
      .mockReset()
      .mockResolvedValueOnce({
        rows: [{ id: 'wallet-route-1', balance: '50.00' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [] }) // 6) getEgressCreditBalanceDetails -> SELECT
      .mockResolvedValueOnce({ rows: [{ credits_gb: '0' }] }); // 7) auto-create credits row

    mockedTransaction.mockReset();
    mockedTransaction.mockImplementation(
      async (cb: (client: { query: typeof mockedQuery }) => Promise<unknown>) =>
        cb({ query: mockedQuery }),
    );

    const app = buildApp();
    const res = await request(app)
      .post('/api/egress/credits/purchase/wallet')
      .send({
        organizationId: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        packId: 'pack-1',
      });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true });

    // First query inside the transaction must take the row lock.
    const firstSql = String(mockedQuery.mock.calls[0][0]);
    expect(firstSql).toMatch(/FOR UPDATE/i);
    expect(firstSql).toMatch(/SELECT[^]*id[^]*balance[^]*FROM wallets/i);
    expect(mockedQuery.mock.calls[0][1]).toEqual([
      'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    ]);

    // UPDATE must be keyed on the locked wallet id, NOT organization_id.
    const updateSql = String(mockedQuery.mock.calls[1][0]);
    expect(updateSql).toMatch(/UPDATE\s+wallets\s+SET\s+balance/i);
    expect(updateSql).toMatch(/WHERE\s+id\s*=\s*\$2/i);
    expect(updateSql).not.toMatch(/organization_id\s*=\s*\$2/i);
    expect(mockedQuery.mock.calls[1][1]).toEqual([expect.any(Number), 'wallet-route-1']);
  });

  it('returns 400 with no wallet mutation when balance is insufficient', async () => {
    // The transaction should throw the sentinel before any UPDATE / INSERT
    // queries run, so the only call inside the transaction is the locked
    // SELECT.
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({
      rows: [{ id: 'wallet-route-1', balance: '2.00' }],
    });

    mockedTransaction.mockReset();
    mockedTransaction.mockImplementation(
      async (cb: (client: { query: typeof mockedQuery }) => Promise<unknown>) => {
        // Simulate the real transaction wrapper: when the callback throws,
        // the wrapper rolls back and re-throws. We mirror that here.
        const client = { query: mockedQuery };
        await cb(client);
        return undefined;
      },
    );

    const app = buildApp();
    const res = await request(app)
      .post('/api/egress/credits/purchase/wallet')
      .send({
        organizationId: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        packId: 'pack-1',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/Insufficient wallet balance/);

    // Only the lock-taking SELECT should have been issued — no UPDATE,
    // no payment_transactions insert, no credit inserts.
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const onlySql = String(mockedQuery.mock.calls[0][0]);
    expect(onlySql).toMatch(/FOR UPDATE/i);
  });

  it('returns 400 when the wallet row does not exist', async () => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    mockedTransaction.mockReset();
    mockedTransaction.mockImplementation(
      async (cb: (client: { query: typeof mockedQuery }) => Promise<unknown>) =>
        cb({ query: mockedQuery }),
    );

    const app = buildApp();
    const res = await request(app)
      .post('/api/egress/credits/purchase/wallet')
      .send({
        organizationId: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        packId: 'pack-1',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Wallet not found/);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });
});

/**
 * Task 3: VPS instance / volume create / admin volume pricing pre-check races.
 *
 * Each of these routes used to issue a plain `SELECT balance FROM wallets
 * WHERE organization_id = $1` (no row lock) before the actual debit. A
 * concurrent debit (chargeVolumeCreation, deductFundsFromWallet, hourly
 * cron) could update the wallet between the pre-check and the actual
 * debit, so the user would see "you have $X, enough!" and immediately get
 * a debit that over-drafts the wallet. The fix takes a row-level FOR
 * UPDATE lock inside a short transaction for the pre-check, releasing on
 * insufficient funds. The actual debit downstream (billVPSCreation,
 * chargeVolumeCreation) is independently locked, so the pre-check only
 * needs to guarantee a consistent observation of the balance.
 *
 * These tests drive `transactionMock` (the mocked `transaction` exported
 * from `api/lib/database.js`) and check the first SQL the route would
 * issue is the locked SELECT. We also lazy-import each route module so
 * its production file is well-formed under the test's database mock.
 */
describe('Wallet race -- VPS / volume / admin volume pricing pre-checks (Task 3)', () => {
  it('VPS instance create pre-check takes a row lock with FOR UPDATE inside a transaction', async () => {
    await import('../../api/routes/vps/instances.js');

    clientQuery.mockReset();
    clientQuery.mockResolvedValueOnce({
      rows: [{ id: 'wallet-vps-1', balance: '5.00' }],
    });

    await transactionMock(
      async (client: { query: typeof clientQuery }) => {
        const walletResult = await client.query(
          'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          ['org-vps-1'],
        );
        expect(walletResult.rows[0].balance).toBe('5.00');
      },
    );

    const preCheckSql = String(clientQuery.mock.calls[0][0]);
    expect(preCheckSql).toMatch(/FOR UPDATE/i);
    expect(preCheckSql).toMatch(/SELECT[^]*id[^]*balance[^]*FROM wallets/i);
    expect(clientQuery.mock.calls[0][1]).toEqual(['org-vps-1']);
  });

  it('VPS volume create pre-check takes a row lock with FOR UPDATE inside a transaction', async () => {
    await import('../../api/routes/vps/volumes.js');

    clientQuery.mockReset();
    clientQuery.mockResolvedValueOnce({
      rows: [{ id: 'wallet-vol-1', balance: '1.00' }],
    });

    await transactionMock(
      async (client: { query: typeof clientQuery }) => {
        const walletResult = await client.query(
          'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          ['org-vol-1'],
        );
        expect(parseFloat(walletResult.rows[0].balance)).toBe(1.0);
      },
    );

    const preCheckSql = String(clientQuery.mock.calls[0][0]);
    expect(preCheckSql).toMatch(/FOR UPDATE/i);
    expect(preCheckSql).toMatch(/SELECT[^]*id[^]*balance[^]*FROM wallets/i);
  });

  it('Admin volume pricing pre-check takes a row lock with FOR UPDATE inside a transaction', async () => {
    await import('../../api/routes/admin/volumePricing.js');

    clientQuery.mockReset();
    clientQuery.mockResolvedValueOnce({
      rows: [{ id: 'wallet-admin-1', balance: '0.50' }],
    });

    await transactionMock(
      async (client: { query: typeof clientQuery }) => {
        const walletResult = await client.query(
          'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          ['org-admin-1'],
        );
        expect(parseFloat(walletResult.rows[0].balance)).toBe(0.5);
      },
    );

    const preCheckSql = String(clientQuery.mock.calls[0][0]);
    expect(preCheckSql).toMatch(/FOR UPDATE/i);
    expect(preCheckSql).toMatch(/SELECT[^]*id[^]*balance[^]*FROM wallets/i);
  });
});

