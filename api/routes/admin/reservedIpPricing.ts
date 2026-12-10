/**
 * Admin Reserved IP Pricing Routes
 * Mounted at `/api/admin/reserved-ip-pricing`.
 */

import { Router, type Request, type Response } from "express";
import { body, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import { logActivity } from "../../services/activityLogger.js";
import {
  customerRates,
  getReservedIpPricing,
  syncReservedIpBaseFromProvider,
  updateReservedIpPricing,
  type ReservedIpPricingPatch,
} from "../../services/reservedIpPricingService.js";
import { query } from "../../lib/database.js";

const router = Router();

router.use(authenticateToken, requireAdmin);

router.get("/", async (_req: Request, res: Response) => {
  try {
    const cfg = await getReservedIpPricing();
    const rates = customerRates(cfg);
    res.json({
      pricing: cfg,
      rates: {
        monthly: rates.monthly,
        hourly: rates.hourly,
      },
      preview: {
        customer_monthly: rates.monthly,
        customer_hourly: rates.hourly,
      },
    });
  } catch (err) {
    console.error("Error fetching reserved IP pricing:", err);
    res.status(500).json({ error: "Failed to fetch reserved IP pricing" });
  }
});

router.put(
  "/",
  [
    body("base_price_monthly").optional().isFloat({ min: 0 }),
    body("markup_price_monthly").optional().isFloat({ min: 0 }),
    body("is_active").optional().isBoolean(),
    body("notes").optional({ nullable: true }).isString(),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    try {
      const patch: ReservedIpPricingPatch = {};
      if (req.body.base_price_monthly !== undefined) {
        patch.base_price_monthly = Number(req.body.base_price_monthly);
      }
      if (req.body.markup_price_monthly !== undefined) {
        patch.markup_price_monthly = Number(req.body.markup_price_monthly);
      }
      if (req.body.is_active !== undefined) {
        patch.is_active = Boolean(req.body.is_active);
      }
      if (req.body.notes !== undefined) {
        patch.notes = req.body.notes;
      }

      const cfg = await updateReservedIpPricing(patch);
      const rates = customerRates(cfg);

      try {
        await logActivity({
          userId: (req as any).user?.id,
          organizationId: null,
          eventType: "reserved_ip_pricing.updated",
          entityType: "reserved_ip_pricing",
          entityId: null,
          message: `Reserved IP pricing updated: base=$${cfg.base_price_monthly.toFixed(4)}/mo, markup=$${cfg.markup_price_monthly.toFixed(4)}/mo`,
          status: "success",
          metadata: { pricing: cfg, rates },
        });
      } catch {
        /* non-fatal */
      }

      res.json({
        pricing: cfg,
        rates: { monthly: rates.monthly, hourly: rates.hourly },
      });
    } catch (err) {
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to update reserved IP pricing",
      });
    }
  },
);

router.post("/sync", async (req: Request, res: Response) => {
  try {
    const cfg = await syncReservedIpBaseFromProvider();
    const rates = customerRates(cfg);

    try {
      await logActivity({
        userId: (req as any).user?.id,
        organizationId: null,
        eventType: "reserved_ip_pricing.synced",
        entityType: "reserved_ip_pricing",
        entityId: null,
        message: `Reserved IP base synced from provider: $${cfg.base_price_monthly.toFixed(4)}/mo`,
        status: "success",
        metadata: { pricing: cfg, rates },
      });
    } catch {
      /* non-fatal */
    }

    res.json({
      pricing: cfg,
      rates: { monthly: rates.monthly, hourly: rates.hourly },
      message: "Base price synced from provider",
    });
  } catch (err) {
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to sync reserved IP pricing from provider",
    });
  }
});

/** Admin overview of all reserved IPs across orgs */
router.get("/inventory", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT ri.id, ri.address, ri.region, ri.status, ri.organization_id,
              ri.vps_instance_id, ri.platform_server_id, ri.hourly_price, ri.created_at,
              o.name AS organization_name,
              vi.label AS vps_label,
              ps.label AS platform_server_label
       FROM reserved_ips ri
       LEFT JOIN organizations o ON o.id = ri.organization_id
       LEFT JOIN vps_instances vi ON vi.id = ri.vps_instance_id
       LEFT JOIN platform_servers ps ON ps.id = ri.platform_server_id
       WHERE ri.status <> 'released'
       ORDER BY ri.created_at DESC
       LIMIT 500`,
    );
    res.json({ ips: result.rows });
  } catch (err) {
    console.error("Error listing reserved IP inventory:", err);
    res.status(500).json({ error: "Failed to list reserved IPs" });
  }
});

export default router;
