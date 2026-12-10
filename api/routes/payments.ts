/**
 * Payment Routes for SkyPanelV2
 * Handles PayRam crypto payments, wallet management, and billing
 */

import express, { Request, Response } from "express";
import {
  body,
  param,
  query as queryValidator,
  validationResult,
} from "express-validator";
import {
  createTopupIntent,
  getLatestIntentForOrg,
  getIntentStatusForOrg,
  handleWebhookEvent,
  isPayramConfigured,
  verifyWebhookSignature,
  type PayramWebhookPayload,
} from "../services/payramService.js";
import { getWalletBalance, getWalletTransactions } from "../services/walletService.js";
import { BillingService } from "../services/billingService.js";
import { authenticateToken, requireOrganization } from "../middleware/auth.js";
import { billingMutationRateLimiter, payramWebhookRateLimiter } from "../middleware/rateLimiting.js";
import { query as dbQuery } from "../lib/database.js";
import { config } from "../config/index.js";
import { logActivity } from "../services/activityLogger.js";
import { RoleService } from "../services/roles.js";
import { FraudLabsProService, PAYMENT_MODE } from "../services/fraudLabsProService.js";
import { getClientIP } from "../lib/ipDetection.js";
import { revokeUserCredentials } from "../services/userCredentialRevocation.js";
import {
  getVolumePricingSafe,
  customerRates,
} from "../services/volumePricingService.js";
import {
  OrderPricingError,
  listEnabledTaxCountries,
  parseCheckoutAdjustments,
  quoteOrderPrice,
} from "../services/orderPricingService.js";
import {
  isCheckoutCouponsEnabled,
  isCheckoutTaxEnabled,
} from "../services/checkoutAdjustmentsToggle.js";

const router = express.Router();

type AuthenticatedRequest = Request & {
  user: {
    id: string;
    organizationId: string;
    [key: string]: unknown;
  };
};

const safeParseNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

/**
 * Suspend a user account after a flagged (review) payment, when the admin
 * has opted into `flaggedPaymentAction: 'suspend'` (default is 'deny' — the
 * payment is just rejected). Mirrors the admin single-user suspend path at
 * api/routes/admin/users.ts PUT /:id/status. Admins are exempt, same as
 * that route. Best-effort: a failure here must not change the 403 the
 * caller already returns for the denied payment.
 */
async function suspendUserForFraud(userId: string, reason: string, req: Request): Promise<void> {
  try {
    const userResult = await dbQuery(
      "SELECT id, email, role, status FROM users WHERE id = $1",
      [userId],
    );
    const user = userResult.rows[0];
    if (!user || user.role === "admin" || user.status === "suspended") {
      return;
    }

    await dbQuery(
      `UPDATE users SET status = 'suspended', status_reason = $1, status_updated_at = $2, updated_at = $2 WHERE id = $3`,
      [reason, new Date().toISOString(), userId],
    );

    await revokeUserCredentials(userId, { stampTokensRevokedBefore: true });

    await logActivity(
      {
        userId,
        eventType: "fraud.suspended",
        entityType: "user",
        entityId: userId,
        message: `Account suspended after flagged payment: ${reason}`,
        status: "warning",
        metadata: { reason, targetEmail: user.email },
      },
      req,
    );
  } catch (error) {
    console.error("Failed to suspend user after flagged payment:", error);
  }
}

const parseMetadata = (value: unknown): Record<string, unknown> => {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
};

/**
 * Best-effort transaction categorisation from the description string. Used to
 * badge volume charges on the billing list without a per-row join. The
 * authoritative category for a single transaction comes from the
 * `/transactions/:id` join onto `volume_billing`.
 *
 * Anchored to the description prefix that `volumeBillingService.billVolume`
 * writes (`"Volume Hourly Billing - <label> (<hours>h)"`). We deliberately
 * do NOT substring-match "volume billing" — that's too loose and would badge
 * any future string (admin notes, refund descriptions, etc.) that happens
 * to contain those words.
 */
const categorizeTransactionDescription = (
  description: string | null | undefined,
): "volume" | "reserved_ip" | "other" => {
  if (!description) return "other";
  const d = description.toLowerCase();
  if (d.startsWith("volume hourly billing")) {
    return "volume";
  }
  if (
    d.startsWith("reserved ip hourly billing") ||
    d.startsWith("reserved ip creation") ||
    d.startsWith("reserved ip release settle")
  ) {
    return "reserved_ip";
  }
  return "other";
};

/**
 * PayRam payment webhook (public, signed).
 *
 * Declared BEFORE authenticateToken/requireOrganization so the PayRam server
 * can deliver unauthenticated callbacks. Authenticity is the HMAC signature
 * (X-Payram-Signature, sha256=<hex> over the raw body, keyed with the project
 * API key) — the raw body is captured by the express.json verify hook in
 * api/app.ts, and the path is allowlisted in fraudGate + has its own rate
 * limiter. Respond 2xx fast for valid-signature events (PayRam retries for
 * up to 48h otherwise); processing is idempotent (reference_id + credited_at).
 */
router.post(
  "/payram/webhook",
  payramWebhookRateLimiter,
  (req: Request, res: Response) => {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!rawBody || !Buffer.isBuffer(rawBody)) {
      return res
        .status(400)
        .json({ error: "Webhook raw body unavailable" });
    }

    const signatureHeader = req.headers["x-payram-signature"] as string | undefined;
    const apiKeyHeader = (req.headers["api-key"] ||
      req.headers["API-KEY"]) as string | undefined;

    if (!verifyWebhookSignature(rawBody, signatureHeader, apiKeyHeader)) {
      console.warn("Rejected PayRam webhook with invalid signature:", {
        ip: getClientIP(req, { enableLogging: false }).ip,
        hasSignatureHeader: Boolean(signatureHeader),
      });
      return res.status(401).json({ error: "Invalid signature" });
    }

    let payload: PayramWebhookPayload;
    try {
      payload = JSON.parse(rawBody.toString("utf8")) as PayramWebhookPayload;
    } catch {
      return res.status(400).json({ error: "Invalid JSON body" });
    }
    if (!payload || typeof payload !== "object" || !payload.status) {
      return res.status(400).json({ error: "Invalid webhook payload" });
    }

    // Fire-and-collect: keep the response fast (PayRam times out at 60s);
    // credit work is a single small transaction and safe to await, but a DB
    // failure must not be swallowed — returning 500 triggers PayRam's retry
    // schedule, which is the desired recovery path.
    handleWebhookEvent(payload)
      .then((outcome) => {
        if (outcome.unknownReference) {
          // Validly signed but not one of ours (other project key?). Ack so
          // PayRam does not retry a delivery we will never be able to process.
          console.warn(
            "PayRam webhook for unknown reference — acknowledged and ignored:",
            { reference_id: payload.reference_id, invoice_id: payload.invoice_id, status: payload.status },
          );
        }
        res.status(200).json({ received: true });
      })
      .catch((error) => {
        console.error("PayRam webhook processing failed:", error);
        res.status(500).json({ error: "Webhook processing failed" });
      });
  },
);

// Apply authentication middleware to all routes
router.use(authenticateToken);

// Apply organization guard to all authenticated routes
router.use(requireOrganization);

/**
 * Checkout coupon/tax system flags plus tax countries for the country select.
 * GET /api/payments/checkout-options
 */
router.get("/checkout-options", async (_req: Request, res: Response) => {
  try {
    const [couponsEnabled, taxEnabled, taxCountries] = await Promise.all([
      isCheckoutCouponsEnabled(),
      isCheckoutTaxEnabled(),
      listEnabledTaxCountries(),
    ]);
    res.json({
      success: true,
      couponsEnabled,
      taxEnabled,
      taxCountries,
    });
  } catch (error) {
    console.error("Checkout options error:", error);
    res.status(500).json({ success: false, error: "Failed to load checkout options" });
  }
});

/**
 * Preview coupon + tax for a single checkout amount.
 * POST /api/payments/quote
 */
router.post(
  "/quote",
  [
    body("subtotal").isFloat({ gt: 0 }).withMessage("Subtotal must be greater than 0"),
    body("kind").isIn(["wallet", "vps", "hosting", "platform"]),
    body("couponCode").optional({ nullable: true }).isString().isLength({ max: 64 }),
    body("taxCountry").optional({ nullable: true }).isString().isLength({ max: 8 }),
    body("taxRegion").optional({ nullable: true }).isString().isLength({ max: 64 }),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Validation failed",
        errors: errors.array(),
        code: "VALIDATION_ERROR",
        timestamp: new Date().toISOString(),
      });
    }
    const { organizationId } = (req as AuthenticatedRequest).user;
    const adjustments = parseCheckoutAdjustments(req.body);
    try {
      const breakdown = await quoteOrderPrice({
        organizationId,
        subtotal: Number(req.body.subtotal),
        kind: req.body.kind,
        couponCode: adjustments.couponCode,
        taxCountry: adjustments.taxCountry,
        taxRegion: adjustments.taxRegion,
      });
      res.json({ success: true, breakdown });
    } catch (error) {
      if (error instanceof OrderPricingError) {
        return res.status(error.statusCode).json({
          success: false,
          error: error.message,
          code: error.code,
        });
      }
      console.error("Quote pricing error:", error);
      res.status(500).json({ success: false, error: "Failed to quote price" });
    }
  },
);

/**
 * Public-ish crypto checkout configuration for the Billing UI (min/max top-up
 * hints). Authenticated like the rest of the router — the dialog only renders
 * for logged-in users.
 */
router.get("/payram/config", (_req: Request, res: Response) => {
  if (!isPayramConfigured()) {
    return res.status(503).json({
      success: false,
      error: "Crypto payments are unavailable. Please contact support.",
    });
  }

  res.json({
    success: true,
    config: {
      minTopup: config.PAYRAM_MIN_TOPUP_USD,
      maxTopup: config.PAYRAM_MAX_TOPUP_USD,
      firstTopupMax: config.PAYRAM_FIRST_TOPUP_MAX_USD,
    },
  });
});

/**
 * Latest PayRam top-up intent for the org (any status) — the return page's
 * fallback when PayRam redirects back without a reference in the URL. Distinguishes
 * "credited while you were away" from "still confirming" from "nothing in progress".
 */
router.get(
  "/payram/intents/latest",
  async (req: Request, res: Response) => {
    try {
      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;
      const hasBilling = await RoleService.checkPermission(userId, organizationId, "billing_view");
      if (!hasBilling) {
        return res.status(403).json({ success: false, error: "Insufficient permissions" });
      }

      const intent = await getLatestIntentForOrg(organizationId);
      return res.json({ success: true, intent: intent ?? null });
    } catch (error) {
      console.error("Get latest PayRam intent error:", error);
      return res.status(500).json({ success: false, error: "Internal server error" });
    }
  },
);

/**
 * PayRam intent status for the waiting/polling UI. Stale non-terminal intents
 * are reconciled against PayRam's status API (see payramService), which also
 * covers webhooks PayRam gave up retrying.
 */
router.get(
  "/payram/intents/:referenceId/status",
  [param("referenceId").isLength({ min: 1 }).withMessage("Reference ID is required")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: errors.array(),
        });
      }

      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;
      const hasBilling = await RoleService.checkPermission(userId, organizationId, "billing_view");
      if (!hasBilling) {
        return res.status(403).json({ success: false, error: "Insufficient permissions" });
      }

      const intent = await getIntentStatusForOrg(req.params.referenceId, organizationId);
      if (!intent) {
        return res.status(404).json({ success: false, error: "Intent not found" });
      }
      return res.json({ success: true, intent });
    } catch (error) {
      console.error("Get PayRam intent status error:", error);
      return res.status(500).json({ success: false, error: "Internal server error" });
    }
  },
);

/**
 * Create a PayRam crypto top-up intent (wallet funding).
 */
router.post(
  "/create-payment",
  billingMutationRateLimiter,
  [
    body("amount")
      .isFloat({ min: 0.01 })
      .withMessage("Amount must be at least 0.01")
      .custom((value) => {
        const n = parseFloat(value);
        if (!Number.isFinite(n) || n > config.PAYRAM_MAX_TOPUP_USD) {
          throw new Error(`Amount must not exceed ${config.PAYRAM_MAX_TOPUP_USD}`);
        }
        return true;
      }),
    body("currency")
      .isIn(["USD"])
      .withMessage("Currency must be USD"),
    body("description")
      .isLength({ min: 1, max: 255 })
      .withMessage(
        "Description is required and must be less than 255 characters",
      ),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: errors.array(),
        });
      }

      const { amount, currency, description } = req.body;
      const amountValue = safeParseNumber(amount);
      if (amountValue === null) {
        return res.status(400).json({
          success: false,
          error: "Invalid payment amount",
        });
      }
      const { id: userId, organizationId } = (req as AuthenticatedRequest).user;
      const email = (req as AuthenticatedRequest).user.email as string | undefined;

      const hasPermission = await RoleService.checkPermission(
        userId,
        organizationId,
        "billing_manage",
      );
      if (!hasPermission) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }

      // One FraudLabsPro screen per funding attempt, before the PayRam
      // checkout session. Trusted IPs skip screening.
      const clientIP = getClientIP(req);
      try {
        const createScreen = await FraudLabsProService.screenPayment({
          ip: clientIP.ip,
          email,
          amount: amountValue,
          currency,
          userId,
          organizationId,
          paymentMode: PAYMENT_MODE.OTHER,
        });
        if (createScreen.action === 'blocked') {
          return res.status(403).json({
            success: false,
            error: 'Payment blocked',
            code: 'fraud_blocked',
            reason: createScreen.reason,
            message: createScreen.reason,
          });
        }
        if (createScreen.action === 'flagged') {
          const flpSettings = await FraudLabsProService.getEffectiveSettings();
          if (flpSettings.flaggedPaymentAction === 'suspend') {
            await suspendUserForFraud(
              userId,
              createScreen.reason || 'Payment flagged for manual review',
              req,
            );
          }
          return res.status(403).json({
            success: false,
            error: 'Payment flagged for review',
            code: 'fraud_review',
            reason: createScreen.reason || 'This payment was flagged for manual review.',
            message: createScreen.reason || 'This payment was flagged for manual review.',
            fraudlabsproId: createScreen.fraudlabsproId,
          });
        }
      } catch (fraudError) {
        console.error('Fraud pre-screen error on create-payment:', fraudError);
        if (FraudLabsProService.isEnabled()) {
          return res.status(503).json({
            success: false,
            error: 'Payment screening temporarily unavailable. Please try again later.',
            code: 'fraud_screening_unavailable',
          });
        }
      }

      const result = await createTopupIntent({
        organizationId,
        userId,
        email,
        amountUsd: amountValue,
        description,
        ip: clientIP.ip,
      });

      if (result.success) {
        res.json({
          success: true,
          referenceId: result.referenceId,
          checkoutUrl: result.checkoutUrl,
          expiresAt: result.expiresAt,
        });
      } else {
        res.status(400).json({
          success: false,
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
      }
    } catch (error) {
      console.error("Create payment error:", error);
      res.status(500).json({
        success: false,
        error: "Internal server error",
      });
    }
  },
);

/**
 * Get wallet balance for the organization
 */
router.get(
  "/wallet/balance",
  async (req: Request, res: Response) => {
    try {
      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;

      const hasBilling = await RoleService.checkPermission(
        userId,
        organizationId,
        'billing_view'
      );

      if (!hasBilling) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }

      const balance = await getWalletBalance(organizationId);

      // Return 0 balance if wallet doesn't exist yet (instead of 404)
      res.json({
        success: true,
        balance: balance ?? 0,
      });
    } catch (error) {
      console.error("Get wallet balance error:", error);
      res.status(500).json({
        success: false,
        error: "Internal server error",
      });
    }
  },
);

/**
 * Get wallet transactions for the organization
 */
router.get(
  "/wallet/transactions",
  [
    queryValidator("limit")
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage("Limit must be between 1 and 100"),
    queryValidator("offset")
      .optional()
      .isInt({ min: 0 })
      .withMessage("Offset must be a non-negative integer"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: errors.array(),
        });
      }

      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;

      // only members with the billing_view permission may access the
      // organization wallet.  others receive a 403 to prevent viewing
      // other users' transactions.
      const hasBilling = await RoleService.checkPermission(
        userId,
        organizationId,
        'billing_view'
      );
      if (!hasBilling) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }

      const rawTransactions = await getWalletTransactions(
        organizationId,
        limit,
        offset,
      );
      // Tag each row with a best-effort category so the billing list can badge
      // volume charges. Authoritative categorisation for a single transaction
      // is resolved by the /transactions/:id join onto volume_billing.
      const transactions = (rawTransactions ?? []).map((t: any) => ({
        ...t,
        category: categorizeTransactionDescription(t?.description),
      }));

      res.json({
        success: true,
        transactions,
        pagination: {
          limit,
          offset,
          hasMore: transactions.length === limit,
        },
      });
    } catch (error) {
      console.error("Get wallet transactions error:", error);
      res.status(500).json({
        success: false,
        error: "Internal server error",
      });
    }
  },
);

/**
 * Get payment history for the organization
 */
router.get(
  "/history",
  [
    queryValidator("limit")
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage("Limit must be between 1 and 100"),
    queryValidator("offset")
      .optional()
      .isInt({ min: 0 })
      .withMessage("Offset must be a non-negative integer"),
    queryValidator("status")
      .optional()
      .isIn(["completed", "failed", "cancelled", "refunded"])
      .withMessage(
        "Status must be completed, failed, cancelled, or refunded",
      ),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: errors.array(),
        });
      }

      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;

      const hasBilling = await RoleService.checkPermission(userId, organizationId, 'billing_view');
      if (!hasBilling) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }

      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;
      const status = req.query.status as string;

      const whereClauses: string[] = ["organization_id = $1"];
      const params: Array<string | number> = [organizationId];

      if (status) {
        params.push(status);
        whereClauses.push(`status = $${params.length}`);
      }

      params.push(limit);
      const limitParamIndex = params.length;
      params.push(offset);
      const offsetParamIndex = params.length;

      const sql = `SELECT id, organization_id, amount, currency, description, status, payment_provider AS provider, provider_transaction_id AS provider_payment_id, created_at, updated_at
                   FROM payment_transactions
                   WHERE ${whereClauses.join(" AND ")}
                   ORDER BY created_at DESC
                   LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}`;

      const result = await dbQuery(sql, params);

      res.json({
        success: true,
        payments: result.rows || [],
        pagination: {
          limit,
          offset,
          hasMore: (result.rows || []).length === limit,
        },
      });
    } catch (error) {
      console.error("Get payment history error:", error);
      res.status(500).json({
        success: false,
        error: "Internal server error",
      });
    }
  },
);

/**
 * Get details for a specific payment transaction
 */
router.get(
  "/transactions/:id",
  [param("id").isUUID().withMessage("Transaction ID must be a valid UUID")],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: errors.array(),
        });
      }

      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;

      const hasBilling = await RoleService.checkPermission(userId, organizationId, 'billing_view');
      if (!hasBilling) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }

      const transactionId = req.params.id;

      const result = await dbQuery(
        `SELECT pt.id, pt.organization_id, pt.amount, pt.currency, pt.payment_method,
                pt.payment_provider, pt.provider_transaction_id, pt.status, pt.description,
                pt.metadata, pt.created_at, pt.updated_at,
                vb.volume_id, vb.size_gb AS vb_size_gb, vb.hours_billed AS vb_hours_billed,
                vb.price_per_gb_hour AS vb_rate, vb.billing_period_start AS vb_period_start,
                vb.billing_period_end AS vb_period_end,
                v.label AS volume_label, v.region AS volume_region, v.vps_id AS volume_vps_id,
                vi.label AS vps_label,
                rib.reserved_ip_id, rib.hours_billed AS rib_hours_billed,
                rib.hourly_rate AS rib_rate, rib.billing_period_start AS rib_period_start,
                rib.billing_period_end AS rib_period_end,
                ri.address AS reserved_ip_address, ri.region AS reserved_ip_region
         FROM payment_transactions pt
         LEFT JOIN volume_billing vb ON vb.payment_transaction_id = pt.id
         LEFT JOIN volumes v ON v.id = vb.volume_id
         LEFT JOIN vps_instances vi ON vi.id = v.vps_id
         LEFT JOIN reserved_ip_billing rib ON rib.payment_transaction_id = pt.id
         LEFT JOIN reserved_ips ri ON ri.id = rib.reserved_ip_id
         WHERE pt.id = $1 AND pt.organization_id = $2`,
        [transactionId, organizationId],
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: "Transaction not found",
        });
      }

      const row = result.rows[0];
      const amount = safeParseNumber(row.amount) ?? 0;
      let metadataRaw = row.metadata;
      if (typeof row.metadata === "string") {
        try {
          metadataRaw = JSON.parse(row.metadata);
        } catch {
          metadataRaw = null;
        }
      }
      const metadata =
        metadataRaw && typeof metadataRaw === "object" ? metadataRaw : null;
      const metadataBalance =
        metadata?.balance_after ??
        metadata?.balanceAfter ??
        metadata?.balance ??
        null;
      const balanceAfter = safeParseNumber(metadataBalance);
      const metadataBalanceBefore =
        metadata?.balance_before ?? metadata?.balanceBefore ?? null;
      const balanceBefore =
        safeParseNumber(metadataBalanceBefore) ??
        (balanceAfter !== null
          ? parseFloat((balanceAfter - amount).toFixed(6))
          : null);

      // Surface Block Storage detail when this transaction is a volume charge.
      // `volume_billing` is the per-cycle ledger written by VolumeBillingService
      // and linked back here by payment_transaction_id.
      const volumeBilling =
        row.volume_id != null
          ? {
              volume_id: row.volume_id,
              volume_label: row.volume_label ?? null,
              volume_region: row.volume_region ?? null,
              vps_id: row.volume_vps_id ?? null,
              vps_label: row.vps_label ?? null,
              size_gb:
                row.vb_size_gb != null ? Number(row.vb_size_gb) : null,
              hours_billed:
                row.vb_hours_billed != null
                  ? Number(row.vb_hours_billed)
                  : null,
              price_per_gb_hour:
                row.vb_rate != null ? Number(row.vb_rate) : null,
              billing_period_start: row.vb_period_start ?? null,
              billing_period_end: row.vb_period_end ?? null,
            }
          : null;
      const reservedIpBilling =
        row.reserved_ip_id != null
          ? {
              reserved_ip_id: row.reserved_ip_id,
              address: row.reserved_ip_address ?? null,
              region: row.reserved_ip_region ?? null,
              hours_billed:
                row.rib_hours_billed != null
                  ? Number(row.rib_hours_billed)
                  : null,
              hourly_rate:
                row.rib_rate != null ? Number(row.rib_rate) : null,
              billing_period_start: row.rib_period_start ?? null,
              billing_period_end: row.rib_period_end ?? null,
            }
          : null;
      const category = volumeBilling
        ? "volume"
        : reservedIpBilling
          ? "reserved_ip"
          : categorizeTransactionDescription(row.description);

      res.json({
        success: true,
        transaction: {
          id: row.id,
          organizationId: row.organization_id,
          amount,
          currency: row.currency,
          paymentMethod: row.payment_method,
          provider: row.payment_provider,
          providerPaymentId: row.provider_transaction_id,
          status: row.status,
          description: row.description || "Wallet transaction",
          type: amount >= 0 ? "credit" : "debit",
          balanceBefore,
          balanceAfter,
          metadata,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          category,
          volumeBilling,
          reservedIpBilling,
        },
      });
    } catch (error) {
      console.error("Get transaction details error:", error);
      res.status(500).json({
        success: false,
        error: "Internal server error",
      });
    }
  },
);

/**
 * Customer self-service PayPal payouts are disabled (arbitrary-email cashout risk).
 * Use admin refunds via /api/admin/refunds instead.
 */
router.post(
  "/refund",
  billingMutationRateLimiter,
  async (_req: Request, res: Response) => {
    return res.status(403).json({
      success: false,
      error: "Self-service refunds are disabled. Contact support or an administrator.",
      code: "SELF_SERVICE_PAYOUT_DISABLED",
    });
  },
);

/**
 * Get billing summary for the organization
 * Returns monthly spending totals and statistics
 */
router.get(
  "/billing/summary",
  async (req: Request, res: Response) => {
    try {
      const { organizationId, id: userId } = (req as AuthenticatedRequest).user;

      const hasBilling = await RoleService.checkPermission(
        userId,
        organizationId,
        'billing_view'
      );
      if (!hasBilling) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }

      const summary = await BillingService.getBillingSummary(organizationId);

      res.json({
        success: true,
        summary,
      });
    } catch (error) {
      console.error("Get billing summary error:", error);
      res.status(500).json({
        success: false,
        error: "Failed to load billing summary",
      });
    }
  },
);

/**
 * Get volume billing snapshot for the organization
 * Returns current pricing, per-volume cost summary, and recent ledger history.
 * Read-only view sourced from volume_pricing + volumes + volume_billing.
 *
 * Uses the *safe* pricing variant so a freshly-migrated DB (where the
 * volume_pricing singleton was inserted but the seed hasn't run) renders the
 * billing tab cleanly with an "Active" badge off and $0.00 columns instead of
 * 500-ing the whole endpoint. customerRates is synchronous; no await needed.
 */
router.get("/volumes", async (req: Request, res: Response) => {
  try {
    const { organizationId, id: userId } = (req as AuthenticatedRequest).user;

    const hasBilling = await RoleService.checkPermission(
      userId,
      organizationId,
      "billing_view",
    );
    if (!hasBilling) {
      return res
        .status(403)
        .json({ success: false, error: "Insufficient permissions" });
    }

    const pricingConfig = await getVolumePricingSafe();
    const rates = pricingConfig
      ? customerRates(pricingConfig)
      : { per_gb_month: 0, per_gb_hour: 0 };
    const pricing = pricingConfig
      ? {
          is_active: pricingConfig.is_active,
          per_gb_month: rates.per_gb_month,
          per_gb_hour: rates.per_gb_hour,
          min_size_gb: pricingConfig.min_size_gb,
          max_size_gb: pricingConfig.max_size_gb,
        }
      : {
          is_active: false,
          per_gb_month: 0,
          per_gb_hour: 0,
          min_size_gb: 10,
          max_size_gb: 10240,
        };

    // When pricing is absent we skip the volume/charges queries rather than
    // returning rows with 0/0 derived costs — that would lie to the frontend.
    // The empty arrays let the existing "No volumes." / "No volume charges
    // recorded yet." copy render as the honest answer for an unconfigured
    // system, and the user can still navigate to /volumes to manage their
    // real volumes.
    if (!pricingConfig) {
      res.json({ success: true, pricing, volumes: [], charges: [] });
      return;
    }

    // Per-volume cost summary. Includes both attached and detached (vps_id IS NULL)
    // volumes; excludes terminal 'deleted' status. billed_to_date sums all
    // 'billed' ledger rows for the volume.
    const volumeResult = await dbQuery(
      `SELECT v.id, v.label, v.size_gb, v.region, v.status, v.vps_id,
              vi.label AS vps_label,
              COALESCE(SUM(CASE WHEN vb.status = 'billed' THEN vb.total_amount ELSE 0 END), 0) AS billed_to_date
       FROM volumes v
       LEFT JOIN vps_instances vi ON vi.id = v.vps_id
       LEFT JOIN volume_billing vb ON vb.volume_id = v.id
       WHERE v.organization_id = $1 AND v.status <> 'deleted'
       GROUP BY v.id, vi.label
       ORDER BY (v.vps_id IS NULL) DESC, vi.label, v.label`,
      [organizationId],
    );

    const volumes = (volumeResult?.rows ?? []).map((r: any) => ({
      id: r.id,
      label: r.label,
      size_gb: r.size_gb,
      region: r.region,
      status: r.status,
      vps_id: r.vps_id,
      vps_label: r.vps_label,
      monthly_cost: Number(r.size_gb) * Number(pricing.per_gb_month),
      hourly_cost: Number(r.size_gb) * Number(pricing.per_gb_hour),
      billed_to_date: Number(r.billed_to_date),
    }));

    // Recent ledger history. volume_billing.organization_id is denormalized
    // and indexed (idx_volume_billing_organization_id), so the org filter is
    // efficient. LEFT JOIN volumes so a deleted volume still shows its row.
    const chargeResult = await dbQuery(
      `SELECT vb.id, vb.volume_id, v.label AS volume_label,
              vb.size_gb, vb.hours_billed, vb.total_amount, vb.price_per_gb_hour,
              vb.billing_period_start, vb.billing_period_end, vb.status, vb.created_at
       FROM volume_billing vb
       LEFT JOIN volumes v ON v.id = vb.volume_id
       WHERE vb.organization_id = $1
       ORDER BY vb.billing_period_end DESC
       LIMIT 50`,
      [organizationId],
    );

    const charges = (chargeResult?.rows ?? []).map((r: any) => ({
      id: r.id,
      volume_id: r.volume_id,
      volume_label: r.volume_label,
      size_gb: Number(r.size_gb),
      hours_billed: Number(r.hours_billed),
      total_amount: Number(r.total_amount),
      price_per_gb_hour: Number(r.price_per_gb_hour),
      billing_period_start: r.billing_period_start,
      billing_period_end: r.billing_period_end,
      status: r.status,
      created_at: r.created_at,
    }));

    res.json({ success: true, pricing, volumes, charges });
  } catch (error) {
    console.error("Get volume billing error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to load volume billing",
    });
  }
});

export default router;
