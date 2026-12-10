/**
 * PayRam Service for SkyPanelV2
 *
 * Integration with the self-hosted, non-custodial PayRam crypto payment
 * processor (https://payram.gvps.cloud). Replaces the retired PayPal rail.
 *
 * Flow (v1 — wallet top-up only):
 *   1. `createTopupIntent` — FraudLabsPro-screened (in the route), capped
 *      top-up intent row + PayRam hosted checkout session. The intent id is
 *      sent as PayRam `invoiceID` and echoed back as `invoice_id` in every
 *      webhook, so intent.id IS the invoice id.
 *   2. Customer pays any supported coin/network on PayRam's hosted page.
 *   3. PayRam POSTs signed webhooks (`X-Payram-Signature`, HMAC-SHA256 of the
 *      raw body keyed with the project API key) — the source of truth.
 *   4. `applyPaymentStatus` credits the org wallet EXACTLY ONCE with the
 *      actual received USD (`filled_amount_in_usd`), so underpay/overpay are
 *      handled by definition. PARTIALLY_FILLED is progress-only; a CANCELLED
 *      (expired) intent with partial funds still credits what arrived.
 *
 * Idempotency spine mirrors the retired PayPal capture path: intent.credited_at
 * plus the partial unique index idx_payment_transactions_payram_reference_unique
 * (migration 198) make webhook retries and concurrent polling safe.
 *
 * Outbound calls use the official `payram` SDK for status reads; create-payment
 * is a raw fetch because the SDK serializer strips `invoiceID`/`expire`.
 */

import crypto from 'crypto';
import { Payram } from 'payram';
import { config } from '../config/index.js';
import { query, transaction } from '../lib/database.js';
import type { PoolClient } from 'pg';
import { roundCurrencyAmount } from './walletService.js';
import { logActivity } from './activityLogger.js';

/** Status values from PayRam (webhook `status` / status API `paymentState`). */
export type PayramPaymentState =
  | 'OPEN'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'OVER_FILLED'
  | 'CANCELLED';

/** Normalized lowercase status stored on payram_payment_intents.status. */
export type IntentStatus =
  | 'open'
  | 'partially_filled'
  | 'filled'
  | 'over_filled'
  | 'cancelled';

export interface PayramPaymentInfoItem {
  source_address?: string;
  transaction_hash?: string;
  destination_address?: string;
  block_number?: number;
}

export interface PayramWebhookPayload {
  customer_id?: string;
  invoice_id?: string;
  reference_id?: string;
  status?: PayramPaymentState;
  amount?: string | null;
  currency?: string | null;
  filled_amount?: string | null;
  filled_amount_in_usd?: string | null;
  sponsored_amount?: string | null;
  sponsored_amount_in_usd?: string | null;
  timestamp?: number;
  payment_info?: PayramPaymentInfoItem[];
  confirmation_current?: number;
  confirmation_required?: number;
}

export interface CreateTopupIntentParams {
  organizationId: string;
  userId: string;
  email: string | undefined;
  amountUsd: number;
  description: string;
  ip: string;
}

export interface CreateTopupIntentResult {
  success: boolean;
  referenceId?: string;
  checkoutUrl?: string;
  expiresAt?: string;
  error?: string;
  code?: string;
}

const TOPUP_LINK_TTL_MINUTES = 24 * 60; // PayRam's default expiry window

/* ------------------------------------------------------------------ */
/* Base URL validation (server-side request safety)                    */
/* ------------------------------------------------------------------ */

const PRIVATE_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /\.localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
];

export interface PayramBaseUrlValidation {
  ok: boolean;
  url?: URL;
  error?: string;
}

/**
 * The PayRam base URL is env-fixed (never user-supplied), but still validated
 * before any request: http(s) only, and localhost / loopback / private /
 * reserved hosts are rejected so a misconfigured env cannot point billing
 * traffic at internal services.
 */
export function validatePayramBaseUrl(rawUrl: string): PayramBaseUrlValidation {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'PAYRAM_BASE_URL is not a valid URL' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'PAYRAM_BASE_URL must use http or https' };
  }
  if (parsed.protocol !== 'https:' && config.NODE_ENV === 'production') {
    return { ok: false, error: 'PAYRAM_BASE_URL must use https in production' };
  }
  const host = parsed.hostname;
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    return { ok: false, error: 'PAYRAM_BASE_URL must not point at a localhost/private/reserved address' };
  }
  return { ok: true, url: parsed };
}

export function isPayramConfigured(): boolean {
  return Boolean(config.PAYRAM_BASE_URL && config.PAYRAM_API_KEY);
}

let payramClient: Payram | null = null;

/** Lazily-built SDK client for status reads (retries/timeouts handled by SDK). */
function getPayramClient(): Payram {
  if (!payramClient) {
    const validated = validatePayramBaseUrl(config.PAYRAM_BASE_URL);
    if (!validated.ok) {
      throw new Error(`PayRam is misconfigured: ${validated.error}`);
    }
    payramClient = new Payram({
      apiKey: config.PAYRAM_API_KEY,
      baseUrl: config.PAYRAM_BASE_URL,
      config: {
        timeoutMs: 15_000,
        maxRetries: 2,
        retryPolicy: 'safe',
      },
    });
  }
  return payramClient;
}

/* ------------------------------------------------------------------ */
/* Intent creation                                                     */
/* ------------------------------------------------------------------ */

async function hasCompletedPayramPayment(organizationId: string): Promise<boolean> {
  const result = await query(
    `SELECT 1 FROM payment_transactions
     WHERE organization_id = $1 AND payment_provider = 'payram' AND status = 'completed'
     LIMIT 1`,
    [organizationId],
  );
  return result.rows.length > 0;
}

/**
 * Enforce top-up caps. First crypto top-up per org is capped lower
 * (PAYRAM_FIRST_TOPUP_MAX_USD) until one payment has cleared, a conservative
 * fraud posture for a non-reversible rail.
 */
async function enforceTopupCaps(
  organizationId: string,
  amountUsd: number,
): Promise<string | null> {
  if (amountUsd < config.PAYRAM_MIN_TOPUP_USD) {
    return `Minimum crypto top-up is $${config.PAYRAM_MIN_TOPUP_USD}`;
  }
  if (amountUsd > config.PAYRAM_MAX_TOPUP_USD) {
    return `Crypto top-up must not exceed $${config.PAYRAM_MAX_TOPUP_USD}`;
  }
  const firstCap = config.PAYRAM_FIRST_TOPUP_MAX_USD;
  if (firstCap > 0 && firstCap < config.PAYRAM_MAX_TOPUP_USD && amountUsd > firstCap) {
    const completed = await hasCompletedPayramPayment(organizationId);
    if (!completed) {
      return `First crypto top-up is capped at $${firstCap}. Subsequent top-ups unlock up to $${config.PAYRAM_MAX_TOPUP_USD}.`;
    }
  }
  return null;
}

/**
 * Create a wallet top-up intent and its PayRam hosted checkout session.
 *
 * Raw fetch (not SDK initiatePayment): the SDK request serializer drops
 * `invoiceID`/`expire`, and invoiceID is what binds webhooks back to the intent.
 */
export async function createTopupIntent(
  params: CreateTopupIntentParams,
): Promise<CreateTopupIntentResult> {
  const { organizationId, userId, email, amountUsd, description, ip } = params;

  if (!isPayramConfigured()) {
    return { success: false, error: 'Crypto payments are not configured. Please contact support.', code: 'payram_not_configured' };
  }
  const validated = validatePayramBaseUrl(config.PAYRAM_BASE_URL);
  if (!validated.ok) {
    console.error('PayRam base URL rejected:', validated.error);
    return { success: false, error: 'Crypto payments are misconfigured. Please contact support.', code: 'payram_not_configured' };
  }

  const capError = await enforceTopupCaps(organizationId, amountUsd);
  if (capError) {
    return { success: false, error: capError, code: 'AMOUNT_EXCEEDS_MAX' };
  }

  const expiresAt = new Date(Date.now() + TOPUP_LINK_TTL_MINUTES * 60 * 1000);

  const intentId: string = await transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO payram_payment_intents
         (organization_id, user_id, amount_requested_usd, expires_at, metadata)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [
        organizationId,
        userId,
        amountUsd,
        expiresAt.toISOString(),
        JSON.stringify({ description, ip, created_via: 'billing' }),
      ],
    );
    return inserted.rows[0].id as string;
  });

  let payramResponse: { reference_id?: string; url?: string } | null = null;
  let payramError: string | null = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(`${config.PAYRAM_BASE_URL.replace(/\/$/, '')}/api/v1/payment`, {
        method: 'POST',
        headers: {
          'API-Key': config.PAYRAM_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerEmail: email || 'billing@gvps.cloud',
          customerID: organizationId,
          amountInUSD: amountUsd,
          invoiceID: intentId,
          expire: expiresAt.toISOString(),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        payramError = `PayRam create-payment failed (${response.status}): ${body.slice(0, 300)}`;
      } else {
        payramResponse = (await response.json()) as { reference_id?: string; url?: string };
        if (!payramResponse.reference_id || !payramResponse.url) {
          payramError = `PayRam create-payment returned an incomplete response: ${JSON.stringify(payramResponse).slice(0, 300)}`;
          payramResponse = null;
        }
      }
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    payramError = `PayRam create-payment request failed: ${error instanceof Error ? error.message : String(error)}`;
  }

  if (!payramResponse) {
    // Orphan the intent explicitly — nothing was created at PayRam.
    await query(
      `UPDATE payram_payment_intents
       SET status = 'cancelled', metadata = metadata || $2::jsonb, updated_at = NOW()
       WHERE id = $1 AND credited_at IS NULL`,
      [intentId, JSON.stringify({ error: payramError })],
    ).catch((err) => console.error('Failed to mark failed intent cancelled:', err));
    console.error('PayRam top-up intent creation failed:', payramError);
    return { success: false, error: 'Could not start the crypto checkout. Please try again shortly.', code: 'payram_create_failed' };
  }

  await query(
    `UPDATE payram_payment_intents
     SET reference_id = $2, checkout_url = $3, updated_at = NOW()
     WHERE id = $1`,
    [intentId, payramResponse.reference_id, payramResponse.url],
  );

  return {
    success: true,
    referenceId: payramResponse.reference_id,
    checkoutUrl: payramResponse.url,
    expiresAt: expiresAt.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Webhook signature verification                                      */
/* ------------------------------------------------------------------ */

/**
 * Verify a PayRam webhook delivery.
 *
 * Preferred: `X-Payram-Signature: sha256=<hex>` — HMAC-SHA256 of the exact raw
 * request bytes keyed with the project API key, constant-time compare (same
 * shape as the GitHub webhook precedent in platformGithubService).
 * Fallback: legacy `API-KEY` header carrying the project key verbatim, also
 * constant-time. Neither present/matching → false.
 */
export function verifyWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  apiKeyHeader: string | undefined,
): boolean {
  const apiKey = config.PAYRAM_API_KEY;
  if (!apiKey) return false;

  if (signatureHeader) {
    const expected = `sha256=${crypto.createHmac('sha256', apiKey).update(rawBody).digest('hex')}`;
    const a = Buffer.from(expected);
    const b = Buffer.from(signatureHeader);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  if (apiKeyHeader) {
    const a = Buffer.from(apiKey);
    const b = Buffer.from(apiKeyHeader);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  return false;
}

/* ------------------------------------------------------------------ */
/* Status application + wallet credit (single shared path)             */
/* ------------------------------------------------------------------ */

function normalizeStatus(status: unknown): IntentStatus | null {
  switch (String(status || '').toUpperCase()) {
    case 'OPEN':
      return 'open';
    case 'PARTIALLY_FILLED':
      return 'partially_filled';
    case 'FILLED':
      return 'filled';
    case 'OVER_FILLED':
      return 'over_filled';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return null;
  }
}

const toAmountOrNull = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export interface ApplyStatusParams {
  status: PayramPaymentState | string;
  filledAmountUsd: number | null;
  currency?: string | null;
  confirmationCurrent?: number | null;
  confirmationRequired?: number | null;
  paymentInfo?: PayramPaymentInfoItem[];
  sponsoredAmountUsd?: number | null;
  requestedAmount?: number | null;
}

export interface ApplyStatusResult {
  intentNotFound?: boolean;
  alreadyCredited?: boolean;
  credited?: boolean;
  creditedAmountUsd?: number;
  /** payment_transactions id of the credit row (present when credited). */
  transactionId?: string;
  /** Wallet balance after the credit (present when credited). */
  newBalanceUsd?: number;
  /** True on the first OPEN→CANCELLED transition (expired/abandoned top-up). */
  cancelledTransition?: boolean;
  status?: IntentStatus;
}

function isCreditableStatus(status: IntentStatus, filledUsd: number): boolean {
  if (status === 'filled' || status === 'over_filled') return filledUsd > 0;
  // Expired link that still received (partial) funds — credit what arrived.
  if (status === 'cancelled') return filledUsd > 0;
  return false;
}

/**
 * Apply a PayRam status (webhook payload or reconciled status API response)
 * to an intent and, on the first creditable terminal state, credit the org
 * wallet with the ACTUAL received USD. Exactly-once via intent.credited_at
 * plus the payment_transactions payram unique index.
 */
export async function applyPaymentStatus(
  intentId: string,
  params: ApplyStatusParams,
): Promise<ApplyStatusResult> {
  const status = normalizeStatus(params.status);
  if (!status) {
    return { status: undefined };
  }
  const filledUsd = params.filledAmountUsd !== null && params.filledAmountUsd !== undefined
    ? roundCurrencyAmount(Math.max(params.filledAmountUsd, 0))
    : null;

  const creditable = filledUsd !== null && isCreditableStatus(status, filledUsd);

  const outcome = await transaction(async (client: PoolClient) => {
    const intentResult = await client.query(
      'SELECT id, organization_id, user_id, reference_id, amount_requested_usd, status, filled_amount_usd, credited_at FROM payram_payment_intents WHERE id = $1 FOR UPDATE',
      [intentId],
    );
    const intent = intentResult.rows[0];
    if (!intent) {
      return { intentNotFound: true as const };
    }
    if (intent.credited_at) {
      // Refresh progress fields only; the credit already happened.
      await client.query(
        `UPDATE payram_payment_intents
         SET status = $2,
             filled_amount_usd = COALESCE($3, filled_amount_usd),
             currency = COALESCE($4, currency),
             confirmation_current = $5,
             confirmation_required = $6,
             updated_at = NOW()
         WHERE id = $1`,
        [intentId, status, filledUsd, params.currency ?? null, params.confirmationCurrent ?? null, params.confirmationRequired ?? null],
      );
      return { alreadyCredited: true as const, status };
    }

    if (!creditable) {
      await client.query(
        `UPDATE payram_payment_intents
         SET status = $2,
             filled_amount_usd = COALESCE($3, filled_amount_usd),
             currency = COALESCE($4, currency),
             confirmation_current = $5,
             confirmation_required = $6,
             updated_at = NOW()
         WHERE id = $1`,
        [intentId, status, filledUsd, params.currency ?? null, params.confirmationCurrent ?? null, params.confirmationRequired ?? null],
      );
      return {
        cancelledTransition:
          status === 'cancelled' && intent.status !== 'cancelled' ? true : undefined,
        organizationId: intent.organization_id as string,
        userId: intent.user_id as string | null,
        amountRequestedUsd: parseFloat(intent.amount_requested_usd ?? 0),
        referenceId: (intent.reference_id as string | null) ?? undefined,
        status,
      };
    }

    // Creditable: lock the wallet on the same client, then ledger + credit.
    let creditTransactionId: string | undefined;
    const walletResult = await client.query(
      'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
      [intent.organization_id],
    );
    const wallet = walletResult.rows[0];
    if (!wallet) {
      throw new Error(`Wallet not found for organization ${intent.organization_id}`);
    }

    const currentBalance = parseFloat(wallet.balance);
    const newBalance = roundCurrencyAmount(currentBalance + filledUsd);

    await client.query(
      'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2',
      [newBalance, wallet.id],
    );

    const referenceId: string | null = intent.reference_id;
    const metadata = {
      wallet_type: 'main',
      payment_provider: 'payram',
      payram_reference_id: referenceId,
      payram_invoice_id: intentId,
      amount_requested_usd: params.requestedAmount ?? undefined,
      filled_amount_usd: filledUsd,
      currency: params.currency ?? undefined,
      sponsored_amount_usd: params.sponsoredAmountUsd ?? undefined,
      payment_info: params.paymentInfo ?? [],
      confirmation_current: params.confirmationCurrent ?? 0,
      confirmation_required: params.confirmationRequired ?? 0,
      balance_before: currentBalance,
      balance_after: newBalance,
    };

    try {
      const insertResult = await client.query(
        `INSERT INTO payment_transactions
           (organization_id, amount, currency, payment_method, payment_provider,
            provider_transaction_id, status, description, metadata, credited_at)
         VALUES ($1, $2, 'USD', 'payram', 'payram', $3, 'completed', $4, $5, NOW())
         RETURNING id`,
        [
          intent.organization_id,
          filledUsd,
          referenceId,
          `Crypto wallet top-up via PayRam (${(params.currency || 'crypto').toUpperCase()})`,
          JSON.stringify(metadata),
        ],
      );
      creditTransactionId = insertResult.rows[0].id as string;
    } catch (insertError) {
      // Unique violation on the payram reference index = concurrent handler
      // already credited this payment. Roll forward as already-credited.
      if (insertError && typeof insertError === 'object' && (insertError as { code?: string }).code === '23505') {
        return { alreadyCredited: true as const, status };
      }
      throw insertError;
    }

    await client.query(
      `UPDATE payram_payment_intents
       SET status = $2,
           filled_amount_usd = $3,
           currency = COALESCE($4, currency),
           confirmation_current = $5,
           confirmation_required = $6,
           credited_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [intentId, status, filledUsd, params.currency ?? null, params.confirmationCurrent ?? 0, params.confirmationRequired ?? 0],
    );

    return {
      credited: true as const,
      creditedAmountUsd: filledUsd,
      transactionId: creditTransactionId,
      newBalanceUsd: newBalance,
      organizationId: intent.organization_id as string,
      userId: intent.user_id as string | null,
      referenceId: (intent.reference_id as string | null) ?? undefined,
      status,
    };
  });

  // Post-commit side effects (mirror the retired PayPal capture path).
  if ('credited' in outcome && outcome.credited && 'organizationId' in outcome) {
    const { organizationId, userId } = outcome;
    try {
      await logActivity(
        {
          userId: userId || organizationId,
          organizationId,
          eventType: 'billing.payment.completed',
          entityType: 'payment',
          entityId: intentId,
          message: `Crypto wallet top-up of $${filledUsd?.toFixed(2)} credited`,
          status: 'success',
          metadata: {
            provider: 'payram',
            reference_id: outcome.referenceId ?? undefined,
            credited_amount: filledUsd,
          },
        },
      );
    } catch (err) {
      console.error('PayRam credit activity log failed:', err);
    }

    // Receipt invoice — every completed top-up materializes a paid INV-TXN
    // receipt naming the credit transaction (idempotent: the coverage guard
    // skips transactions an invoice already names, and the daily statement
    // pass can never double-count them either).
    let receiptNumber: string | undefined;
    if (outcome.transactionId) {
      try {
        const { createTransactionReceiptInvoice } = await import('./usageStatementService.js');
        const receipt = await createTransactionReceiptInvoice(
          organizationId,
          outcome.transactionId,
          { userId },
        );
        if (receipt.ok === false) {
          if (receipt.reason === 'already_invoiced') {
            receiptNumber = '(existing)';
          }
        } else {
          receiptNumber = receipt.invoiceNumber;
        }
      } catch (err) {
        console.error(`PayRam receipt invoice for org ${organizationId} failed:`, err);
      }
    }

    // Receipt email — replaces the generic activity-pipeline alert for
    // billing.payment.completed (that event is no longer email-eligible).
    if (userId) {
      try {
        const { resolveUserEmailAndName, sendPaymentReceivedEmail } = await import('./emailService.js');
        const recipient = await resolveUserEmailAndName(userId);
        if (recipient) {
          await sendPaymentReceivedEmail({
            to: recipient.email,
            displayName: recipient.displayName,
            amount: filledUsd ?? 0,
            currency: 'USD',
            referenceId: outcome.referenceId,
            newBalance: outcome.newBalanceUsd,
            invoiceNumber: receiptNumber,
          });
        }
      } catch (err) {
        console.error('PayRam payment-received email failed:', err);
      }
    }

    if (config.STARTUP_SIDE_EFFECTS_ENABLED) {
      for (const [label, resume] of [
        ['VPSes', async () => {
          const { BillingService } = await import('./billingService.js');
          await BillingService.resumeSuspendedVPSesForOrg(organizationId);
        }],
        ['volumes', async () => {
          const { VolumeBillingService } = await import('./volumeBillingService.js');
          await VolumeBillingService.resumeSuspendedVolumesForOrg(organizationId);
        }],
        ['reserved IPs', async () => {
          const { ReservedIpBillingService } = await import('./reservedIpBillingService.js');
          await ReservedIpBillingService.resumeSuspendedForOrg(organizationId);
        }],
        ['hosting retry', async () => {
          const { HostingBillingService } = await import('./hostingBillingService.js');
          await HostingBillingService.retryOverdueForOrganization(organizationId);
        }],
        ['platform retry', async () => {
          const { PlatformBillingService } = await import('./platformBillingService.js');
          await PlatformBillingService.retryOverdueForOrganization(organizationId);
        }],
      ] as const) {
        try {
          await resume();
        } catch (err) {
          console.error(`PayRam top-up for org ${organizationId} credited but ${label} recovery failed:`, err);
        }
      }
    }
  }

  // First transition to CANCELLED with nothing received — log the abandoned
  // top-up once (repeated CANCELLED deliveries are idempotent no-ops).
  if ('cancelledTransition' in outcome && outcome.cancelledTransition && 'organizationId' in outcome) {
    try {
      await logActivity(
        {
          userId: outcome.userId || outcome.organizationId!,
          organizationId: outcome.organizationId,
          eventType: 'billing.payment.cancelled',
          entityType: 'payment',
          entityId: intentId,
          message: `Crypto top-up request of $${outcome.amountRequestedUsd?.toFixed(2)} expired without payment`,
          status: 'warning',
          metadata: {
            provider: 'payram',
            reference_id: outcome.referenceId ?? undefined,
            requested_amount: outcome.amountRequestedUsd,
          },
        },
      );
    } catch (err) {
      console.error('PayRam cancelled-intent activity log failed:', err);
    }
  }

  return outcome;
}

/**
 * Resolve a webhook payload to an intent and apply its status. Lookup order:
 * reference_id first, then invoice_id (= our intent id).
 */
export async function handleWebhookEvent(payload: PayramWebhookPayload): Promise<ApplyStatusResult & { unknownReference?: boolean }> {
  const referenceId = typeof payload.reference_id === 'string' ? payload.reference_id : null;
  const invoiceId = typeof payload.invoice_id === 'string' ? payload.invoice_id : null;

  let intentId: string | null = null;
  if (referenceId) {
    const result = await query(
      'SELECT id FROM payram_payment_intents WHERE reference_id = $1',
      [referenceId],
    );
    intentId = (result.rows[0]?.id as string) || null;
  }
  if (!intentId && invoiceId) {
    const result = await query(
      'SELECT id FROM payram_payment_intents WHERE id::text = $1 OR reference_id = $1',
      [invoiceId],
    );
    intentId = (result.rows[0]?.id as string) || null;
  }

  if (!intentId) {
    return { unknownReference: true, status: normalizeStatus(payload.status) ?? undefined };
  }

  const filled = toAmountOrNull(payload.filled_amount_in_usd);
  const sponsored = toAmountOrNull(payload.sponsored_amount_in_usd);
  const requested = toAmountOrNull(payload.amount);

  return applyPaymentStatus(intentId, {
    status: payload.status || 'OPEN',
    filledAmountUsd: filled,
    currency: payload.currency ?? null,
    confirmationCurrent: payload.confirmation_current ?? null,
    confirmationRequired: payload.confirmation_required ?? null,
    paymentInfo: payload.payment_info ?? [],
    sponsoredAmountUsd: sponsored,
    requestedAmount: requested,
  });
}

/* ------------------------------------------------------------------ */
/* Intent reads + reconciliation                                       */
/* ------------------------------------------------------------------ */

export interface IntentView {
  id: string;
  referenceId: string | null;
  amountRequestedUsd: number;
  status: IntentStatus;
  filledAmountUsd: number | null;
  currency: string | null;
  confirmationCurrent: number | null;
  confirmationRequired: number | null;
  expiresAt: string;
  /**
   * PayRam hosted-checkout URL for this intent (stored since migration 202;
   * reconstructed from PAYRAM_BASE_URL for older rows). Powers the
   * pending-top-up resume banner on /billing.
   */
  checkoutUrl: string | null;
  creditedAt: string | null;
  createdAt: string;
  /** Epoch seconds of the last local write — staleness signal for reconciliation. */
  updatedEpoch: number;
}

const INTENT_VIEW_COLUMNS = `id, reference_id, amount_requested_usd, status, filled_amount_usd,
  currency, confirmation_current, confirmation_required, expires_at, checkout_url, credited_at, created_at,
  EXTRACT(EPOCH FROM (updated_at)) AS updated_epoch`;

/**
 * Checkout URL for an intent row: the URL captured at create-payment time
 * (migration 202+), or the reconstruction for older rows from PayRam's
 * documented hosted-page shape — create-payment returns
 * «base»/payments?reference_id=«ref»&host=«base».
 */
function resolveCheckoutUrl(storedUrl: unknown, referenceId: string | null): string | null {
  if (typeof storedUrl === 'string' && storedUrl.length > 0) return storedUrl;
  if (!referenceId) return null;
  const base = (config.PAYRAM_BASE_URL ?? '').replace(/\/+$/, '');
  if (!base) return null;
  return `${base}/payments?reference_id=${referenceId}&host=${base}`;
}

function mapIntentRow(row: Record<string, unknown>): IntentView {
  const asString = (value: unknown, fallback = ''): string =>
    value === null || value === undefined ? fallback : String(value);
  const asNumber = (value: unknown): number => parseFloat(String(value ?? '0')) || 0;
  const referenceId = row.reference_id == null ? null : asString(row.reference_id);
  return {
    id: asString(row.id),
    referenceId,
    amountRequestedUsd: asNumber(row.amount_requested_usd),
    status: row.status as IntentStatus,
    filledAmountUsd: row.filled_amount_usd == null ? null : asNumber(row.filled_amount_usd),
    currency: row.currency == null ? null : asString(row.currency),
    confirmationCurrent: row.confirmation_current == null ? null : asNumber(row.confirmation_current),
    confirmationRequired: row.confirmation_required == null ? null : asNumber(row.confirmation_required),
    expiresAt: new Date(asString(row.expires_at)).toISOString(),
    checkoutUrl: resolveCheckoutUrl(row.checkout_url, referenceId),
    creditedAt: row.credited_at ? new Date(asString(row.credited_at)).toISOString() : null,
    createdAt: new Date(asString(row.created_at)).toISOString(),
    updatedEpoch: Number(row.updated_epoch) || 0,
  };
}

export async function getIntentByReference(
  referenceId: string,
  organizationId?: string,
): Promise<IntentView | null> {
  const result = await query(
    `SELECT ${INTENT_VIEW_COLUMNS} FROM payram_payment_intents
     WHERE reference_id = $1 ${organizationId ? 'AND organization_id = $2' : ''}
     LIMIT 1`,
    organizationId ? [referenceId, organizationId] : [referenceId],
  );
  return result.rows[0] ? mapIntentRow(result.rows[0]) : null;
}

export async function getLatestIntent(organizationId: string): Promise<IntentView | null> {
  const result = await query(
    `SELECT ${INTENT_VIEW_COLUMNS} FROM payram_payment_intents
     WHERE organization_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [organizationId],
  );
  return result.rows[0] ? mapIntentRow(result.rows[0]) : null;
}

const STALE_REFRESH_MS = 60 * 1000;

/**
 * Live-fetch a non-terminal intent from PayRam and apply the result — the
 * reconciliation path for webhooks PayRam gave up retrying (7 failed
 * long-term retries) and for stalled confirmation-progress deliveries.
 * Best-effort: failures return the locally-known intent unchanged.
 */
async function reconcileFromPayram(intent: IntentView): Promise<IntentView> {
  if (!intent.referenceId) return intent;
  try {
    const payment = await getPayramClient().payments.getPaymentRequest(intent.referenceId);
    const data = payment as Record<string, unknown>;
    const state = data.paymentState ?? data.payment_state ?? data.status;
    const filled =
      toAmountOrNull(data.filled_amount_in_usd) ??
      toAmountOrNull(data.filledAmountInUSD) ??
      toAmountOrNull(data.filled_amount_usd);
    await applyPaymentStatus(intent.id, {
      status: String(state ?? 'OPEN'),
      filledAmountUsd: filled !== null ? filled : intent.filledAmountUsd,
      currency: (data.currencySymbol as string) ?? intent.currency,
      requestedAmount: toAmountOrNull(data.amountInUSD) ?? intent.amountRequestedUsd,
    });
    const refreshed = await query(
      `SELECT ${INTENT_VIEW_COLUMNS} FROM payram_payment_intents WHERE id = $1`,
      [intent.id],
    );
    return refreshed.rows[0] ? mapIntentRow(refreshed.rows[0]) : intent;
  } catch (error) {
    console.error(`PayRam reconciliation fetch failed for intent ${intent.id}:`, error);
    return intent;
  }
}

/** Status read for the authenticated polling endpoints. */
export async function getIntentStatusForOrg(
  referenceId: string,
  organizationId: string,
): Promise<IntentView | null> {
  let intent = await getIntentByReference(referenceId, organizationId);
  if (!intent) return null;

  const nonTerminal = intent.creditedAt === null && intent.status !== 'cancelled';
  const stale = Date.now() - intent.updatedEpoch * 1000 > STALE_REFRESH_MS;
  if (nonTerminal && stale) {
    intent = await reconcileFromPayram(intent);
  }
  return intent;
}

/**
 * Latest intent for the org (any status — the billing return page's fallback
 * when no reference id is in the URL). Stale non-terminal intents reconcile.
 */
export async function getLatestIntentForOrg(organizationId: string): Promise<IntentView | null> {
  const intent = await getLatestIntent(organizationId);
  if (!intent) return null;
  const nonTerminal = intent.creditedAt === null && intent.status !== 'cancelled';
  const stale = Date.now() - intent.updatedEpoch * 1000 > STALE_REFRESH_MS;
  if (nonTerminal && stale) {
    return reconcileFromPayram(intent);
  }
  return intent;
}
