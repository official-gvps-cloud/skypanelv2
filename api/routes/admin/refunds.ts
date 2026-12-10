import express, { type Request, type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import { query } from "../../lib/database.js";
import { RefundService } from "../../services/refundService.js";
import { logActivity } from "../../services/activityLogger.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

/**
 * GET /api/admin/refunds
 * List all refunds with filters
 */
router.get("/", async (req: Request, res: Response) => {
  try {
    const { status, organization_id, limit, offset } = req.query;
    const refunds = await RefundService.listRefunds({
      organizationId: organization_id as string | undefined,
      status: status as string | undefined,
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });
    res.json({ refunds });
  } catch (error) {
    console.error("Failed to get refunds:", error);
    res.status(500).json({ error: "Failed to get refunds" });
  }
});

/**
 * GET /api/admin/refunds/context
 * Fetch the refundable context for a given (organization_id, original_transaction_id)
 * so the admin UI can show the max-refundable amount BEFORE confirming.
 *
 * MUST be declared before GET /:id or Express will match "context" as an id.
 *
 * Returns:
 *   walletBalance          - current main-wallet balance for the org
 *   captureAmount          - absolute original captured amount (the PayPal deposit)
 *   alreadyRefunded        - sum of completed refunds linked to that capture
 *   maxRefundable          - min(walletBalance, captureAmount - alreadyRefunded)
 *   captureIdResolved      - the PayPal capture id that will be used (or null)
 */
router.get("/context", async (req: Request, res: Response) => {
  try {
    const organizationId = req.query.organization_id as string | undefined;
    const originalTransactionId = req.query.original_transaction_id as string | undefined;
    const paypalCaptureIdParam = req.query.paypal_capture_id as string | undefined;

    if (!organizationId) {
      return res.status(400).json({ error: "organization_id is required" });
    }

    // Wallet balance
    const walletRow = await query(
      `SELECT balance FROM wallets WHERE organization_id = $1`,
      [organizationId],
    );
    const walletBalance = walletRow.rows.length > 0
      ? parseFloat(walletRow.rows[0].balance)
      : 0;

    let captureAmount = 0;
    let alreadyRefunded = 0;
    let captureId: string | null = paypalCaptureIdParam || null;

    if (originalTransactionId) {
      const sourceRow = await query(
        `SELECT amount, provider_capture_id,
                COALESCE(metadata->>'capture_id', NULL) AS meta_capture_id
         FROM payment_transactions
         WHERE id = $1 AND organization_id = $2`,
        [originalTransactionId, organizationId],
      );
      if (sourceRow.rows.length === 0) {
        return res.status(404).json({ error: "Original transaction not found for this organization" });
      }
      const src = sourceRow.rows[0];
      captureAmount = Math.abs(parseFloat(src.amount));
      captureId = captureId || src.provider_capture_id || src.meta_capture_id || null;
    } else if (paypalCaptureIdParam) {
      const sourceRow = await query(
        `SELECT amount
         FROM payment_transactions
         WHERE organization_id = $1
           AND (provider_capture_id = $2 OR COALESCE(metadata->>'capture_id', '') = $2)
         ORDER BY created_at ASC
         LIMIT 1`,
        [organizationId, paypalCaptureIdParam],
      );
      if (sourceRow.rows.length > 0) {
        captureAmount = Math.abs(parseFloat(sourceRow.rows[0].amount));
      }
    }

    if (captureId) {
      const priorRow = await query(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM refunds
         WHERE paypal_capture_id = $1
           AND status IN ('completed', 'processing')`,
        [captureId],
      );
      alreadyRefunded = parseFloat(priorRow.rows[0]?.total ?? 0);
    }

    const remainingCapture = Math.max(0, captureAmount - alreadyRefunded);
    const maxRefundable = captureId
      ? Math.max(0, Math.min(walletBalance, remainingCapture))
      : 0;

    res.json({
      walletBalance,
      captureAmount,
      alreadyRefunded,
      remainingCapture,
      maxRefundable,
      captureIdResolved: captureId,
      currency: "USD",
    });
  } catch (error) {
    console.error("Failed to get refund context:", error);
    res.status(500).json({ error: "Failed to get refund context" });
  }
});

/**
 * GET /api/admin/refunds/:id
 * Get a single refund detail
 */
router.get("/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await query(
      `SELECT r.*, u.email as user_email, org.name as organization_name, ib.email as initiated_by_email
       FROM refunds r
       JOIN users u ON u.id = r.user_id
       JOIN organizations org ON org.id = r.organization_id
       LEFT JOIN users ib ON ib.id = r.initiated_by
       WHERE r.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Refund not found" });
    }
    res.json({ refund: result.rows[0] });
  } catch (error) {
    console.error("Failed to get refund:", error);
    res.status(500).json({ error: "Failed to get refund" });
  }
});

/**
 * POST /api/admin/refunds
 * Create a new refund (admin-initiated)
 */
router.post("/", async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  try {
    const {
      organization_id,
      user_id,
      original_transaction_id,
      original_billing_cycle_id,
      original_hosting_subscription_id,
      paypal_capture_id,
      amount,
      currency,
      reason,
    } = req.body;

    if (!organization_id || !user_id || !amount || !reason) {
      return res.status(400).json({ error: "organization_id, user_id, amount, and reason are required" });
    }

    const refundAmount = parseFloat(amount);
    if (!(refundAmount > 0)) {
      return res.status(400).json({ error: "Refund amount must be greater than zero" });
    }

    // PayPal is retired as a payment rail, so provider refunds no longer
    // exist. This endpoint now serves wallet-only refund paths (hosting
    // cancellation / VPS prorate). For goodwill adjustments on wallet
    // top-ups, use the manual-adjust endpoint
    // (POST /api/admin/billing/transactions) instead.

    const { refundId, status } = await RefundService.createRefund({
      organizationId: organization_id,
      userId: user_id,
      originalTransactionId: original_transaction_id,
      originalBillingCycleId: original_billing_cycle_id,
      originalHostingSubscriptionId: original_hosting_subscription_id,
      paypalCaptureId: paypal_capture_id,
      amount: refundAmount,
      currency: currency || "USD",
      reason,
      initiatedBy: userId,
      initiatedByType: "admin",
    });

    await logActivity({
      userId,
      organizationId: organization_id,
      eventType: "billing.refund.created",
      entityType: "refund",
      entityId: refundId,
      message: `Admin created refund of ${refundAmount} ${currency || "USD"}`,
      status: "success",
      metadata: { reason },
    });

    res.status(201).json({ refundId, status });
  } catch (error: any) {
    console.error("Failed to create refund:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create refund" });
  }
});

/**
 * POST /api/admin/refunds/:id/process
 * Process a pending refund (wallet-only paths — provider refunds are retired)
 */
router.post("/:id/process", async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  try {
    const { id } = req.params;
    const refundResult = await query(
      `SELECT original_hosting_subscription_id FROM refunds WHERE id = $1`,
      [id]
    );
    if (refundResult.rows.length === 0) {
      return res.status(404).json({ error: "Refund not found" });
    }

    if (!refundResult.rows[0].original_hosting_subscription_id) {
      return res.status(400).json({
        error:
          "Provider refunds are retired (PayPal removed). Use the manual wallet-adjust endpoint (POST /api/admin/billing/transactions) for goodwill credits.",
      });
    }

    const result = await RefundService.processHostingWalletRefund(id);

    if (result.success) {
      await logActivity({
        userId,
        eventType: "billing.refund.processed",
        entityType: "refund",
        entityId: id,
        message: `Admin processed wallet refund: ${result.message}`,
        status: "success",
      });
    }

    res.json(result);
  } catch (error: any) {
    console.error("Failed to process refund:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to process refund" });
  }
});

/**
 * POST /api/admin/refunds/:id/cancel
 * Cancel a pending refund
 */
router.post("/:id/cancel", async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  try {
    const { id } = req.params;
    const result = await query(
      `UPDATE refunds SET status = 'cancelled', updated_at = now() WHERE id = $1 AND status = 'pending' RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(400).json({ error: "Refund not found or not in pending status" });
    }

    await logActivity({
      userId,
      organizationId: result.rows[0].organization_id,
      eventType: "billing.refund.cancelled",
      entityType: "refund",
      entityId: id,
      message: `Admin cancelled refund`,
      status: "success",
    });

    res.json({ success: true });
  } catch (error: any) {
    console.error("Failed to cancel refund:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to cancel refund" });
  }
});

export default router;
