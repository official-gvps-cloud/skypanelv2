/**
 * Daily usage statements — platform-wide invoice materialization.
 *
 * Wallets / payment_transactions remain the source of truth for hourly
 * billing (see invoiceLedgerService.ts). The gap this service closes:
 * hosting cycles auto-invoice via HostingBillingService.ensureInvoiceForCycle,
 * but VPS/volume/egress/reserved-IP/App Platform wallet debits (and any other
 * completed debit) never materialize a billing_invoices row unless the
 * customer manually generates one. The admin AR ledger therefore only ever
 * showed orgs that self-generated invoices. This service turns every
 * otherwise-uninvoiced completed wallet debit into exactly one paid
 * statement invoice per organization per completed UTC day (per currency),
 * so /admin/billing?tab=invoices reflects ALL customers.
 *
 * Exclusions (a debit already invoiced elsewhere is never re-stated):
 * - hosting renewal debits linked to an invoiced hosting_billing_cycles row
 * - transactions already named by another invoice (sourceTransactionId
 *   receipts, or a prior statement covering the same org/day/currency)
 *
 * Coverage is recognized for invoices whose data names transaction ids
 * (sourceTransactionId / coveredTransactionIds) — a linkage every current
 * receipt and statement records — and, for legacy receipts written before
 * those markers existed, by parsing the deterministic
 * "Payment transactions from <date> to <date>" description together with the
 * invoice row's created_at: every in-window debit created no later than the
 * receipt counts as covered (equal ends = single-transaction INV-TXN
 * receipt; a range = the top-50 batch span). Legacy receipts that carry
 * neither a marker nor that description remain undetectable.
 *
 * Statements only cover COMPLETED UTC days, so a statement is immutable once
 * written. Recording a payment here never credits or debits an org wallet.
 */

import { randomUUID } from 'crypto';
import type { PoolClient } from 'pg';
import { query, transaction } from '../lib/database.js';
import { config } from '../config/index.js';
import { InvoiceService } from './invoiceService.js';
import { themeService, resolveThemePalette } from './themeService.js';

/** Dedicated advisory lock so the cron tick and the admin trigger cannot
 *  generate the same statement concurrently. Receipt generators acquire the
 *  same key (in blocking mode) around their coverage check + insert, so a
 *  concurrently running statement pass cannot invoice the same debit in
 *  between. */
export const USAGE_STATEMENT_LOCK_KEY = 917_326_450_001;

export const DEFAULT_STATEMENT_LOOKBACK_DAYS = 30;
export const MAX_STATEMENT_LOOKBACK_DAYS = 90;

export interface UsageStatementCandidate {
  id: string;
  organizationId: string;
  organizationName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  amount: number;
  currency: string;
  description: string | null;
  createdAt: Date;
  metadata: Record<string, unknown> | null;
  statementDay: string;
}

export interface CreatedUsageStatement {
  invoiceId: string;
  invoiceNumber: string;
  organizationId: string;
  organizationName: string | null;
  statementDay: string;
  currency: string;
  transactionCount: number;
  totalAmount: number;
}

export interface UsageStatementRunSummary {
  created: CreatedUsageStatement[];
  locked: boolean;
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function toNumber(value: unknown): number {
  const parsed = typeof value === 'string' ? parseFloat(value) : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function statementDayOf(createdAt: Date): string {
  return createdAt.toISOString().slice(0, 10);
}

/**
 * Group candidate rows into (organization, UTC day, currency) buckets. Pure.
 */
export function buildStatementGroups(
  rows: UsageStatementCandidate[],
): Map<string, UsageStatementCandidate[]> {
  const groups = new Map<string, UsageStatementCandidate[]>();
  for (const row of rows) {
    const key = `${row.organizationId}|${row.statementDay}|${row.currency}`;
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(row);
    } else {
      groups.set(key, [row]);
    }
  }
  return groups;
}

/**
 * Derive the wallet balance framing for a statement from the day's FULL
 * settled transaction list (credits included): the balance before the first
 * transaction of the day and after the last one, when recorded. Pure.
 */
export function deriveStatementWalletBalances(
  rows: Array<Pick<UsageStatementCandidate, 'createdAt' | 'metadata'>>,
): {
  walletBalanceBefore: number | null;
  walletBalanceAfter: number | null;
} {
  const ordered = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  return {
    walletBalanceBefore:
      first && first.metadata?.balance_before != null
        ? toNumber(first.metadata.balance_before)
        : null,
    walletBalanceAfter:
      last && last.metadata?.balance_after != null
        ? toNumber(last.metadata.balance_after)
        : null,
  };
}

interface InvoiceCoverage {
  /** `${org}|${day}|${currency}` buckets that already have a statement. */
  statementKeys: Set<string>;
  /** Transaction ids already named by a standalone receipt invoice or a
   *  prior statement's coveredTransactionIds. */
  receiptedTransactionIds: Set<string>;
  /** Time windows covered by receipts that predate the coverage markers.
   *  Every receipt used to carry the deterministic description
   *  "Payment transactions from <date> to <date>" (equal ends = single
   *  INV-TXN receipt, a range = the top-50 batch span), so those receipts
   *  are recognized by window instead of by id. */
  legacyReceiptWindows: LegacyReceiptWindow[];
}

interface LegacyReceiptWindow {
  organizationId: string;
  /** Inclusive window bounds on the covered transactions' created_at. */
  from: Date;
  to: Date;
  /** The receipt's own created_at — an invoice cannot name a transaction
   *  created after it, so only earlier (or equal) transactions are covered. */
  invoiceCreatedAt: Date;
}

const LEGACY_RECEIPT_DESCRIPTION = /^Payment transactions from (.+?) to (.+)$/;

function toDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const time = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(time) ? new Date(time) : null;
  }
  return null;
}

/**
 * Which debits are already invoiced: prior daily statements (by org/day/
 * currency key), per-transaction receipts (sourceTransactionId), and legacy
 * marker-less receipts (description window + created_at bound). The invoice
 * `data` JSONB arrives already parsed by the pg driver, so the coverage
 * rules stay in plain TypeScript.
 */
export function deriveInvoiceCoverage(
  invoices: Array<{
    organizationId: string;
    data: Record<string, unknown> | null;
    createdAt?: Date | string | null;
  }>,
): InvoiceCoverage {
  const statementKeys = new Set<string>();
  const receiptedTransactionIds = new Set<string>();
  const legacyReceiptWindows: LegacyReceiptWindow[] = [];

  for (const invoice of invoices) {
    const data = invoice.data;
    if (!data) continue;

    if (data.sourceType === 'daily_usage_statement') {
      const day = typeof data.statementDay === 'string' ? data.statementDay : null;
      const currency =
        typeof data.currency === 'string' && data.currency ? data.currency.toUpperCase() : 'USD';
      if (day) {
        statementKeys.add(`${invoice.organizationId}|${day}|${currency}`);
      }
    }

    for (const key of ['sourceTransactionId', ...(['coveredTransactionIds'] as const)]) {
      const value = data[key];
      if (key === 'sourceTransactionId' && typeof value === 'string' && value) {
        receiptedTransactionIds.add(value);
      }
      if (key === 'coveredTransactionIds' && Array.isArray(value)) {
        for (const txnId of value) {
          if (typeof txnId === 'string') receiptedTransactionIds.add(txnId);
        }
      }
    }

    // Legacy receipts (pre-marker) stored no transaction reference; their
    // deterministic description is the only record of what they covered.
    // A window is only usable when the invoice row's created_at is known —
    // it bounds which in-window transactions the receipt can have named.
    if (typeof data.description === 'string') {
      const match = data.description.match(LEGACY_RECEIPT_DESCRIPTION);
      const invoiceCreatedAt = toDate(invoice.createdAt);
      if (match && invoiceCreatedAt) {
        const from = toDate(match[1]);
        const to = toDate(match[2]);
        if (from && to && from.getTime() <= to.getTime()) {
          legacyReceiptWindows.push({ organizationId: invoice.organizationId, from, to, invoiceCreatedAt });
        }
      }
    }
  }

  return { statementKeys, receiptedTransactionIds, legacyReceiptWindows };
}

/** Whether a transaction's creation time falls inside a legacy receipt's
 *  window AND predates the receipt itself. Pure. */
function isLegacyWindowCovered(
  organizationId: string,
  transactionCreatedAt: Date,
  coverage: InvoiceCoverage,
): boolean {
  const time = transactionCreatedAt.getTime();
  return coverage.legacyReceiptWindows.some(
    (window) =>
      window.organizationId === organizationId &&
      time >= window.from.getTime() &&
      time <= window.to.getTime() &&
      time <= window.invoiceCreatedAt.getTime(),
  );
}

function isCovered(
  candidate: Pick<
    UsageStatementCandidate,
    'id' | 'organizationId' | 'statementDay' | 'currency' | 'createdAt'
  >,
  coverage: InvoiceCoverage,
): boolean {
  if (coverage.receiptedTransactionIds.has(candidate.id)) {
    return true;
  }
  if (isLegacyWindowCovered(candidate.organizationId, candidate.createdAt, coverage)) {
    return true;
  }
  return coverage.statementKeys.has(
    `${candidate.organizationId}|${candidate.statementDay}|${candidate.currency}`,
  );
}

/**
 * The organization's invoices created since `since`, reduced to invoice
 * coverage. When `client` is given the scan runs inside the caller's
 * transaction — receipt generators pass the client that holds the
 * usage-statement advisory lock so the check and the insert are serialized
 * against the statement pass.
 */
async function loadInvoiceCoverage(
  organizationId: string,
  since: Date,
  client?: PoolClient,
): Promise<InvoiceCoverage> {
  const queryFn = client
    ? (text: string, params: unknown[]) => client.query(text, params)
    : (text: string, params: unknown[]) => query(text, params);

  const result = await queryFn(
    `SELECT bi.data, bi.created_at
     FROM billing_invoices bi
     WHERE bi.organization_id = $1
       AND bi.created_at >= $2`,
    [organizationId, since],
  );

  return deriveInvoiceCoverage(
    result.rows.map((row: Record<string, unknown>) => ({
      organizationId,
      data: parseJsonObject(row.data),
      createdAt: toDate(row.created_at),
    })),
  );
}

/** A payment transaction to check for prior invoicing. `createdAt` enables
 *  legacy-receipt coverage: marker-less receipts are recognized by the
 *  transaction falling inside the receipt's description window, created no
 *  later than the receipt itself. */
export type ReceiptCandidate = string | { id: string; createdAt?: unknown };

/**
 * Whether a payment transaction is already named by any invoice — a manual
 * receipt (data.sourceTransactionId), a daily statement that covered it
 * (data.coveredTransactionIds), or a legacy marker-less receipt whose
 * deterministic description window contains the transaction's createdAt.
 * Receipt generators call this before creating a new invoice so the same
 * debit is never invoiced twice. `since` should be the transaction's
 * creation time: no invoice created before the transaction exists can name
 * it.
 */
export async function isTransactionReceipted(
  organizationId: string,
  transaction: ReceiptCandidate,
  since: Date,
  client?: PoolClient,
): Promise<boolean> {
  const candidate = typeof transaction === 'string' ? { id: transaction } : transaction;
  const receipted = await findReceiptedTransactionIds(organizationId, [candidate], since, client);
  return receipted.has(candidate.id);
}

/**
 * Batch form of isTransactionReceipted: which of the given payment
 * transactions are already named by an invoice (one coverage scan instead of
 * one per transaction). `since` should be a lower bound on the transactions'
 * creation times — no invoice created before a transaction exists can name
 * it. Candidates that carry a createdAt are also matched against legacy
 * marker-less receipt windows; plain-id candidates only match invoices that
 * name transaction ids explicitly.
 */
export async function findReceiptedTransactionIds(
  organizationId: string,
  transactions: ReceiptCandidate[],
  since: Date,
  client?: PoolClient,
): Promise<Set<string>> {
  const receipted = new Set<string>();
  const candidates = transactions.map((transaction) =>
    typeof transaction === 'string' ? { id: transaction, createdAt: null } : transaction,
  );
  if (candidates.length === 0) {
    return receipted;
  }

  const coverage = await loadInvoiceCoverage(organizationId, since, client);
  for (const candidate of candidates) {
    if (coverage.receiptedTransactionIds.has(candidate.id)) {
      receipted.add(candidate.id);
      continue;
    }
    const createdAt = toDate(candidate.createdAt);
    if (createdAt && isLegacyWindowCovered(organizationId, createdAt, coverage)) {
      receipted.add(candidate.id);
    }
  }
  return receipted;
}

export type CreateTransactionReceiptResult =
  | { ok: true; invoiceId: string; invoiceNumber: string }
  | { ok: false; reason: 'not_found' | 'already_invoiced' };

/**
 * Create the paid INV-TXN receipt invoice for one wallet transaction, unless
 * an invoice already names it. Shared by the user-facing
 * POST /invoices/from-transaction route and the PayRam credit hook so both
 * produce identical receipts under the same double-count guard (statement
 * advisory lock + coverage check). Never touches the org wallet.
 */
export async function createTransactionReceiptInvoice(
  organizationId: string,
  transactionId: string,
  options?: { userId?: string | null; userName?: string; userEmail?: string },
): Promise<CreateTransactionReceiptResult> {
  const result = await query(
    `SELECT id, organization_id, amount, currency, description, status, metadata, created_at
     FROM payment_transactions
     WHERE id = $1 AND organization_id = $2`,
    [transactionId, organizationId],
  );
  if (result.rows.length === 0) {
    return { ok: false, reason: 'not_found' };
  }
  // Named txn: `transaction` would shadow the database helper of the same name.
  const txn = result.rows[0];

  const invoiceNumber = `INV-TXN-${Date.now()}`;

  const amountRaw =
    typeof txn.amount === 'string'
      ? parseFloat(txn.amount)
      : Number(txn.amount ?? 0);
  const amountValue = Number.isFinite(amountRaw) ? amountRaw : 0;
  const currency = txn.currency || 'USD';

  const invoiceData = InvoiceService.generateInvoiceFromTransactions(
    organizationId,
    [
      {
        description: txn.description || 'Wallet transaction',
        amount: amountValue,
        currency,
        createdAt: txn.created_at ? new Date(txn.created_at).toISOString() : undefined,
      },
    ],
    invoiceNumber,
    options?.userId ?? undefined,
    options?.userName,
    options?.userEmail,
  );

  const txMeta = typeof txn.metadata === 'string'
    ? JSON.parse(txn.metadata)
    : txn.metadata;
  invoiceData.walletBalanceBefore = txMeta?.balance_before ?? txMeta?.balanceBefore ?? null;
  invoiceData.walletBalanceAfter = txMeta?.balance_after ?? txMeta?.balanceAfter ?? null;

  const themeConfig = await themeService.getThemeConfig();
  const themePalette = resolveThemePalette(themeConfig);

  const htmlContent = await InvoiceService.generateInvoiceHTML(
    invoiceData,
    config.COMPANY_NAME,
    config.COMPANY_LOGO_URL,
    themePalette,
  );

  const invoiceId: string | null = await transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [USAGE_STATEMENT_LOCK_KEY]);

    const alreadyInvoiced = await isTransactionReceipted(
      organizationId,
      { id: txn.id, createdAt: txn.created_at },
      new Date(txn.created_at),
      client,
    );
    if (alreadyInvoiced) {
      return null;
    }

    return InvoiceService.createInvoice(
      organizationId,
      invoiceNumber,
      htmlContent,
      {
        ...invoiceData,
        sourceTransactionId: transactionId,
      } as unknown as Record<string, unknown>,
      invoiceData.total,
      invoiceData.currency || 'USD',
      client,
    );
  });

  if (invoiceId === null) {
    return { ok: false, reason: 'already_invoiced' };
  }
  return { ok: true, invoiceId, invoiceNumber };
}

interface OrganizationDirectory {
  names: Map<string, string>;
  ownerIds: Map<string, string>;
  ownerNames: Map<string, string>;
  ownerEmails: Map<string, string>;
}

async function loadOrganizationDirectory(db: PoolClient): Promise<OrganizationDirectory> {
  // Column-narrowed on purpose: never pull password_hash / secrets into the
  // statement-pass process memory (the hourly cron holds these Maps while it
  // walks every uninvoiced org/day).
  const [orgs, users] = await Promise.all([
    db.query('SELECT o.id, o.name, o.owner_id FROM organizations o'),
    db.query('SELECT u.id, u.name, u.email FROM users u'),
  ]);

  const directory: OrganizationDirectory = {
    names: new Map(),
    ownerIds: new Map(),
    ownerNames: new Map(),
    ownerEmails: new Map(),
  };

  for (const row of orgs.rows) {
    const record = row as Record<string, unknown>;
    const id = String(record.id);
    directory.names.set(id, String(record.name ?? '') || 'Unknown organization');
    if (record.owner_id) directory.ownerIds.set(id, String(record.owner_id));
  }
  for (const row of users.rows) {
    const record = row as Record<string, unknown>;
    directory.ownerNames.set(String(record.id), String(record.name ?? ''));
    directory.ownerEmails.set(String(record.id), String(record.email ?? ''));
  }

  return directory;
}

/**
 * Completed wallet debits for completed UTC days that are not linked to an
 * invoiced hosting cycle. Platform-wide (every organization, never scoped to
 * the caller). All filters are static SQL; timestamps and the status value
 * are bound as parameters.
 */
async function findUnhostedDebits(
  db: PoolClient,
  since: Date,
  cutoff: Date,
): Promise<Array<Omit<UsageStatementCandidate, 'statementDay' | 'organizationName' | 'ownerId' | 'ownerName' | 'ownerEmail'>>> {
  const result = await db.query(
    `SELECT pt.*
     FROM payment_transactions pt
     WHERE pt.status = $3
       AND pt.amount < 0
       AND pt.created_at >= $1
       AND pt.created_at < $2
       AND NOT EXISTS (
         SELECT 1 FROM hosting_billing_cycles hbc
         WHERE hbc.payment_transaction_id = pt.id
           AND hbc.invoice_id IS NOT NULL
       )
     ORDER BY pt.created_at ASC`,
    [since, cutoff, 'completed'],
  );

  return result.rows.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    amount: toNumber(row.amount),
    currency: String(row.currency || 'USD').toUpperCase(),
    description: (row.description as string) ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    metadata: parseJsonObject(row.metadata),
  }));
}

async function findInvoiceCoverage(db: PoolClient, since: Date): Promise<InvoiceCoverage> {
  const result = await db.query(
    `SELECT bi.organization_id, bi.data, bi.created_at
     FROM billing_invoices bi
     WHERE bi.created_at >= $1`,
    [since],
  );

  return deriveInvoiceCoverage(
    result.rows.map((row: Record<string, unknown>) => ({
      organizationId: String(row.organization_id),
      data: parseJsonObject(row.data),
      createdAt: toDate(row.created_at),
    })),
  );
}

/**
 * All of an organization's settled (completed/refunded) transactions per UTC
 * day in the window — credits included — so statement wallet balances are the
 * day's true opening/closing balances, not balances around the uninvoiced
 * subset. Keyed `${org}|${day}`.
 */
async function findDayBalances(
  db: PoolClient,
  since: Date,
  cutoff: Date,
): Promise<Map<string, { walletBalanceBefore: number | null; walletBalanceAfter: number | null }>> {
  const result = await db.query(
    `SELECT pt.*
     FROM payment_transactions pt
     WHERE (pt.status = $3 OR pt.status = $4)
       AND pt.created_at >= $1
       AND pt.created_at < $2
     ORDER BY pt.created_at ASC`,
    [since, cutoff, 'completed', 'refunded'],
  );

  const byDay = new Map<string, Array<{ createdAt: Date; metadata: Record<string, unknown> | null }>>();
  for (const raw of result.rows) {
    const row = raw as Record<string, unknown>;
    const createdAt =
      row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at));
    const key = `${String(row.organization_id)}|${statementDayOf(createdAt)}`;
    const bucket = byDay.get(key);
    const entry = { createdAt, metadata: parseJsonObject(row.metadata) };
    if (bucket) {
      bucket.push(entry);
    } else {
      byDay.set(key, [entry]);
    }
  }

  const balances = new Map<string, { walletBalanceBefore: number | null; walletBalanceAfter: number | null }>();
  for (const [key, rows] of byDay) {
    const derived = deriveStatementWalletBalances(rows);
    balances.set(key, derived);
  }
  return balances;
}

interface PlannedUsageStatement {
  organizationId: string;
  organizationName: string | null;
  statementDay: string;
  currency: string;
  invoiceNumber: string;
  invoiceData: ReturnType<typeof InvoiceService.generateInvoiceFromTransactions>;
  coveredCandidates: Array<{ id: string; createdAt: Date }>;
  /** Lower bound for the coverage re-check (earliest debit created_at). */
  coverageSince: Date;
  transactionCount: number;
  totalAmount: number;
}

/**
 * Generate daily usage statement invoices for every organization with
 * otherwise-uninvoiced completed wallet debits. Idempotent: re-running skips
 * (org, day, currency) buckets that already have a statement. Returns the
 * created statements so callers (cron log, admin trigger) can report them.
 *
 * Two-phase so HTML rendering never holds the advisory lock (receipt
 * generators already render outside the lock): discovery under try-lock,
 * then per-statement HTML outside the lock + a short blocking-lock insert
 * that re-checks coverage before writing.
 */
export async function generateDailyUsageStatements(options?: {
  lookbackDays?: number;
  now?: Date;
  generatedBy?: string;
}): Promise<UsageStatementRunSummary> {
  const lookbackDays = Math.min(
    MAX_STATEMENT_LOOKBACK_DAYS,
    Math.max(1, Math.floor(options?.lookbackDays ?? DEFAULT_STATEMENT_LOOKBACK_DAYS)),
  );
  const now = options?.now ?? new Date();
  const generatedBy = options?.generatedBy ?? 'automation';

  type Discovery =
    | { kind: 'busy' }
    | { kind: 'empty' }
    | { kind: 'ready'; plans: PlannedUsageStatement[] };

  const discovery: Discovery = await transaction(async (client: PoolClient) => {
    const lock = await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [
      USAGE_STATEMENT_LOCK_KEY,
    ]);
    if (!lock.rows[0]?.locked) {
      return { kind: 'busy' };
    }

    const cutoff = startOfUtcDay(now);
    const since = new Date(cutoff.getTime() - lookbackDays * 24 * 60 * 60 * 1000);
    const [debits, coverage] = await Promise.all([
      findUnhostedDebits(client, since, cutoff),
      findInvoiceCoverage(client, since),
    ]);

    const uninvoicedBase = debits
      .map((debit) => ({ ...debit, statementDay: statementDayOf(debit.createdAt) }))
      .filter((candidate) => !isCovered(candidate, coverage));
    if (uninvoicedBase.length === 0) {
      return { kind: 'empty' };
    }

    // Loaded only when there is something to invoice: the directory scans the
    // organizations/users tables, which is pure overhead on the common no-op
    // hourly run.
    const [directory, dayBalances] = await Promise.all([
      loadOrganizationDirectory(client),
      findDayBalances(client, since, cutoff),
    ]);

    const uninvoiced: UsageStatementCandidate[] = uninvoicedBase.map((debit) => {
      const ownerId = directory.ownerIds.get(debit.organizationId) ?? null;
      return {
        ...debit,
        organizationName: directory.names.get(debit.organizationId) ?? null,
        ownerId,
        ownerName: ownerId ? directory.ownerNames.get(ownerId) ?? null : null,
        ownerEmail: ownerId ? directory.ownerEmails.get(ownerId) ?? null : null,
      };
    });

    const plans: PlannedUsageStatement[] = [];
    for (const group of buildStatementGroups(uninvoiced).values()) {
      const organizationId = group[0].organizationId;
      const statementDay = group[0].statementDay;
      const currency = group[0].currency;
      const invoiceNumber = `INV-DAILY-${Date.now()}-${randomUUID().slice(0, 8)}`;

      const invoiceData = InvoiceService.generateInvoiceFromTransactions(
        organizationId,
        group.map((row) => ({
          description: row.description ?? undefined,
          amount: row.amount,
          currency: row.currency,
          createdAt: row.createdAt.toISOString(),
        })),
        invoiceNumber,
        group[0].ownerId ?? undefined,
        group[0].ownerName ?? undefined,
        group[0].ownerEmail ?? undefined,
        group[0].organizationName ?? undefined,
      );

      invoiceData.title = 'Daily Usage Statement';
      invoiceData.description = `Wallet usage charges for ${statementDay} (UTC)`;
      invoiceData.status = 'paid';
      const balances =
        dayBalances.get(`${organizationId}|${statementDay}`) ??
        deriveStatementWalletBalances(group);
      invoiceData.walletBalanceBefore = balances.walletBalanceBefore;
      invoiceData.walletBalanceAfter = balances.walletBalanceAfter;

      const earliestCreatedAt = group.reduce(
        (min, row) => (row.createdAt.getTime() < min.getTime() ? row.createdAt : min),
        group[0].createdAt,
      );

      plans.push({
        organizationId,
        organizationName: group[0].organizationName,
        statementDay,
        currency,
        invoiceNumber,
        invoiceData,
        coveredCandidates: group.map((row) => ({ id: row.id, createdAt: row.createdAt })),
        coverageSince: earliestCreatedAt,
        transactionCount: group.length,
        totalAmount: invoiceData.total,
      });
    }

    return { kind: 'ready', plans };
  });

  if (discovery.kind === 'busy') {
    return { created: [], locked: false };
  }
  if (discovery.kind === 'empty') {
    return { created: [], locked: true };
  }

  // HTML + theme resolve outside the lock so a multi-org backfill does not
  // stall every concurrent receipt create for the full render duration.
  const themeConfig = await themeService.getThemeConfig();
  const themePalette = resolveThemePalette(themeConfig);

  const created: CreatedUsageStatement[] = [];
  for (const plan of discovery.plans) {
    const htmlContent = await InvoiceService.generateInvoiceHTML(
      plan.invoiceData,
      undefined,
      undefined,
      themePalette,
    );

    const invoiceId = await transaction(async (client: PoolClient) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [USAGE_STATEMENT_LOCK_KEY]);

      // Re-check under the lock: a receipt (or another statement pass) may
      // have covered this bucket while we rendered HTML. If ANY debit is now
      // covered, skip the whole bucket — the HTML and total were rendered
      // for the full set, so inserting a partial one would misstate the
      // document. The hourly billing.daily_usage_statements tick re-plans
      // the uncovered remainder on its next run.
      const coverage = await loadInvoiceCoverage(
        plan.organizationId,
        plan.coverageSince,
        client,
      );
      const stillOpen = plan.coveredCandidates.every(
        (candidate) =>
          !isCovered(
            {
              id: candidate.id,
              organizationId: plan.organizationId,
              statementDay: plan.statementDay,
              currency: plan.currency,
              createdAt: candidate.createdAt,
            },
            coverage,
          ),
      );
      if (!stillOpen) {
        return null;
      }

      return InvoiceService.createInvoice(
        plan.organizationId,
        plan.invoiceNumber,
        htmlContent,
        {
          ...plan.invoiceData,
          sourceType: 'daily_usage_statement',
          statementDay: plan.statementDay,
          currency: plan.currency,
          coveredTransactionIds: plan.coveredCandidates.map((c) => c.id),
          generatedBy,
        } as Record<string, unknown>,
        plan.invoiceData.total,
        plan.invoiceData.currency || plan.currency,
        client,
      );
    });

    if (!invoiceId) continue;

    created.push({
      invoiceId,
      invoiceNumber: plan.invoiceNumber,
      organizationId: plan.organizationId,
      organizationName: plan.organizationName,
      statementDay: plan.statementDay,
      currency: plan.currency,
      transactionCount: plan.transactionCount,
      totalAmount: plan.totalAmount,
    });
  }

  return { created, locked: true };
}
