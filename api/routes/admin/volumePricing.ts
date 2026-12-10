/**
 * Admin Volume Billing Routes
 *
 * Mounted at `/api/admin/volume-billing`.
 *
 * Replaces the deprecated SSD/NVMe tier model with:
 *   - Global pricing config (`/pricing`): admin sets the base (upstream cost)
 *     and markup, per GB/month. Customer rate = base + markup.
 *   - Cross-org volumes management (`/volumes`): list / create-on-behalf /
 *     resize-grow / delete. Billing runs from creation to deletion via the
 *     hourly cron (see VolumeBillingService), mirroring how the upstream
 *     provider bills the platform.
 */

import { Router, type Request, type Response } from "express";
import { body, param, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import { query, transaction } from "../../lib/database.js";
import { handleProviderError } from "../../lib/errorHandling.js";
import { logActivity } from "../../services/activityLogger.js";
import {
  getVolumePricing,
  updateVolumePricing,
  customerRates,
  volumeHourlyCost,
  volumeMonthlyCost,
  type VolumePricingPatch,
} from "../../services/volumePricingService.js";
import {
  attachVolume,
  createAttachedVolume,
  deleteVolumeFinalize,
  detachVolume,
  fetchVolume,
  resizeVolumeGrow,
  toProviderInstanceId,
  validateNewVolume,
  ValidationFailure,
  VOLUME_PROVIDER_TYPE,
} from "../../services/volumeHelpers.js";
import { VolumeBillingService } from "../../services/volumeBillingService.js";
import { perGbHourlyRate } from "../../services/volumePricingService.js";

const router = Router();

router.use(authenticateToken, requireAdmin);

/**
 * GET /api/admin/volume-billing/pricing
 * Global pricing config + live customer-rate preview.
 */
router.get("/pricing", async (_req: Request, res: Response) => {
  try {
    const cfg = await getVolumePricing();
    const rates = customerRates(cfg);
    res.json({
      pricing: cfg,
      rates: {
        per_gb_month: rates.per_gb_month,
        per_gb_hour: rates.per_gb_hour,
      },
      preview: {
        min_size_gb_monthly: volumeMonthlyCost(cfg.min_size_gb, cfg),
        max_size_gb_monthly: volumeMonthlyCost(cfg.max_size_gb, cfg),
        sample_50gb_monthly: volumeMonthlyCost(50, cfg),
        sample_50gb_hourly: volumeHourlyCost(50, cfg),
      },
    });
  } catch (err: any) {
    console.error("Error fetching volume pricing config:", err);
    res.status(500).json({ error: "Failed to fetch volume pricing config" });
  }
});

/**
 * PUT /api/admin/volume-billing/pricing
 * Update the global volume pricing config.
 */
router.put(
  "/pricing",
  [
    body("base_price_per_gb_month").optional().isFloat({ min: 0 }),
    body("markup_price_per_gb_month").optional().isFloat({ min: 0 }),
    body("min_size_gb").optional().isInt({ min: 1 }),
    body("max_size_gb").optional().isInt({ min: 1 }),
    body("max_volumes_per_provider").optional().isInt({ min: 1 }),
    body("is_active").optional().isBoolean(),
    body("notes").optional({ nullable: true }).isString(),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const patch: VolumePricingPatch = {};
      const fields: Array<keyof VolumePricingPatch> = [
        "base_price_per_gb_month",
        "markup_price_per_gb_month",
        "min_size_gb",
        "max_size_gb",
        "max_volumes_per_provider",
        "is_active",
        "notes",
      ];
      for (const f of fields) {
        if (req.body[f] !== undefined) {
          // @ts-expect-error dynamic assignment of a known union field
          patch[f] = req.body[f];
        }
      }

      if (
        patch.min_size_gb !== undefined &&
        patch.max_size_gb !== undefined &&
        patch.min_size_gb > patch.max_size_gb
      ) {
        res
          .status(400)
          .json({ error: "Minimum size cannot exceed maximum size" });
        return;
      }

      const cfg = await updateVolumePricing(patch);
      await logActivity({
        userId: (req as any).user?.id,
        eventType: "volume_pricing.updated",
        entityType: "volume_pricing",
        entityId: "config",
        message: `Volume pricing updated: base=$${cfg.base_price_per_gb_month.toFixed(4)}/GB/mo, markup=$${cfg.markup_price_per_gb_month.toFixed(4)}/GB/mo`,
        status: "success",
      });

      res.json({
        pricing: cfg,
        rates: { ...customerRates(cfg) },
      });
    } catch (err: any) {
      console.error("Error updating volume pricing config:", err);
      res.status(500).json({ error: "Failed to update volume pricing config" });
    }
  },
);

/**
 * GET /api/admin/volume-billing/targets
 * Lightweight list of organizations + their VPS instances that are valid
 * targets for create-on-behalf. Filters out instances with no resolvable
 * region (resolvable either from vps_instances.region directly or from
 * configuration->region), since a region is mandatory to create a volume.
 *
 * Returns { targets: [{ organization_id, organization_name,
 *   instances: [{ id, label, status, region }] }] }
 */
router.get("/targets", async (req: Request, res: Response) => {
  try {
    const { org_id } = req.query;

    // Region is stored inside the JSONB `configuration` column (key "region"),
    // not as a top-level column. We only need the region code for volume
    // creation, so no region-label JOIN is required here.
    const result = await query(
      `SELECT v.id,
              v.organization_id,
              v.label,
              v.status,
              v.configuration::jsonb->>'region' AS region,
              o.name AS organization_name
       FROM vps_instances v
       JOIN organizations o ON o.id = v.organization_id
       WHERE ($1::uuid IS NULL OR v.organization_id = $1::uuid)
         AND COALESCE(NULLIF(v.configuration::jsonb->>'region', ''), '') <> ''
       ORDER BY o.name ASC, v.label ASC`,
      [org_id ?? null],
    );

    // Group by organization for the picker UI.
    const byOrg = new Map<
      string,
      { organization_id: string; organization_name: string; instances: any[] }
    >();
    for (const row of result.rows) {
      let group = byOrg.get(row.organization_id);
      if (!group) {
        group = {
          organization_id: row.organization_id,
          organization_name: row.organization_name,
          instances: [],
        };
        byOrg.set(row.organization_id, group);
      }
      group.instances.push({
        id: row.id,
        label: row.label,
        status: row.status,
        region: row.region,
      });
    }

    res.json({ targets: Array.from(byOrg.values()) });
  } catch (err: any) {
    console.error("Error fetching create-on-behalf targets:", err);
    res.status(500).json({ error: "Failed to fetch targets" });
  }
});

/**
 * GET /api/admin/volume-billing/volumes
 * List all volumes across organizations (with optional filters).
 */
router.get("/volumes", async (req: Request, res: Response) => {
  try {
    const { region, status, org_id } = req.query;
    const conditions: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (region) {
      conditions.push(`v.region = $${idx++}`);
      values.push(region);
    }
    if (status) {
      conditions.push(`v.status = $${idx++}`);
      values.push(status);
    } else {
      conditions.push(`v.status <> 'deleted'`);
    }
    if (org_id) {
      conditions.push(`v.organization_id = $${idx++}`);
      values.push(org_id);
    }

    const where = `WHERE ${conditions.join(" AND ")}`;

    const result = await query(
      `SELECT v.id, v.organization_id, v.vps_id, v.provider_volume_id,
              v.label, v.region, v.size_gb, v.status,
              v.filesystem_path, v.encryption_enabled, v.hourly_price,
              v.last_billed_at, v.created_at, v.updated_at,
              o.name as organization_name,
              vi.label as vps_label, vi.provider_instance_id as vps_provider_instance_id
       FROM volumes v
       JOIN organizations o ON o.id = v.organization_id
       LEFT JOIN vps_instances vi ON vi.id = v.vps_id
       ${where}
       ORDER BY v.created_at DESC`,
      values,
    );

    res.json({ volumes: result.rows || [] });
  } catch (err: any) {
    console.error("Error fetching volumes:", err);
    res.status(500).json({ error: "Failed to fetch volumes" });
  }
});

/**
 * POST /api/admin/volume-billing/volumes
 * Admin create-on-behalf: creates a Block Storage volume and attaches it to
 * the specified VPS. Body: { organization_id, vps_id, label, size_gb,
 * encryption_enabled }.
 */
router.post(
  "/volumes",
  [
    body("organization_id").isUUID(),
    body("vps_id").isUUID(),
    body("label").isString().trim().isLength({ min: 1, max: 255 }),
    body("size_gb").isInt({ min: 1 }),
    body("encryption_enabled").optional().isBoolean(),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const { organization_id, vps_id, label, size_gb, encryption_enabled } =
        req.body;

      const vpsRes = await query(
        `SELECT id,
                provider_instance_id,
                configuration::jsonb->>'region' AS region
         FROM vps_instances
         WHERE id = $1 AND organization_id = $2`,
        [vps_id, organization_id],
      );
      const vps = vpsRes.rows[0];
      if (!vps) {
        res.status(404).json({ error: "VPS not found in that organization" });
        return;
      }
      const providerInstanceId = toProviderInstanceId(vps.provider_instance_id);
      if (providerInstanceId === null) {
        res
          .status(400)
          .json({ error: "Instance is missing provider reference" });
        return;
      }
      const region = vps.region?.trim();
      if (!region) {
        res.status(400).json({ error: "Instance is missing a region" });
        return;
      }

      const countRes = await query(
        `SELECT COUNT(*)::int AS count FROM volumes
         WHERE vps_id = $1 AND status <> 'deleted'`,
        [vps_id],
      );
      const currentCount = countRes.rows[0]?.count ?? 0;
      const validationError = await validateNewVolume(
        Number(size_gb),
        currentCount,
      );
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

      // Check wallet balance before creating — charge the first hour at creation
      // time, matching VPS billing behavior and Linode's billing contract.
      // The pre-check takes a row-level FOR UPDATE lock so the balance we
      // observe is consistent with what `VolumeBillingService.chargeVolumeCreation`
      // will see when it locks the row again to perform the debit (no TOCTOU
      // between pre-check and debit).
      const cfg = await getVolumePricing();
      const hourlyRate = Number(
        (perGbHourlyRate(cfg) * Number(size_gb)).toFixed(8),
      );
      type WalletCheck =
        | { kind: "insufficient"; required: number; available: number };
      let walletCheck: WalletCheck | null = null;
      await transaction(async (client) => {
        const walletResult = await client.query(
          "SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
          [organization_id],
        );
        if (walletResult.rows.length === 0) {
          // No wallet row at all -> treat as $0.00 available.
          walletCheck = { kind: "insufficient", required: hourlyRate, available: 0 };
          throw new Error("__insufficient_balance__");
        }
        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < hourlyRate) {
          walletCheck = {
            kind: "insufficient",
            required: hourlyRate,
            available: currentBalance,
          };
          throw new Error("__insufficient_balance__");
        }
      }).catch((err) => {
        if (
          err instanceof Error &&
          err.message === "__insufficient_balance__"
        ) {
          return; // handled below via walletCheck
        }
        throw err;
      });
      if (walletCheck) {
        res.status(400).json({
          error: `Insufficient wallet balance. Required: $${hourlyRate.toFixed(6)}, Available: $${walletCheck.available.toFixed(6)}. Please add funds to your wallet.`,
          code: "INSUFFICIENT_BALANCE",
          required: walletCheck.required,
          available: walletCheck.available,
        });
        return;
      }

      const volume = await createAttachedVolume(
        {
          organizationId: organization_id,
          vpsId: vps_id,
          label,
          sizeGb: Number(size_gb),
          encryptionEnabled: Boolean(encryption_enabled),
        },
        providerInstanceId,
        region,
      );

      // Charge the first hour at creation time. Failure rolls back the volume.
      let billingSuccess = false;
      try {
        billingSuccess = await VolumeBillingService.chargeVolumeCreation(
          organization_id,
          volume.id,
          label,
          Number(size_gb),
          hourlyRate,
        );
      } catch (billingErr) {
        console.error("Error processing volume creation billing:", billingErr);
        billingSuccess = false;
      }

      if (!billingSuccess) {
        console.warn(
          `Volume billing failed for ${label} (${volume.id}) (admin) — rolling back`,
        );
        try {
          await deleteVolumeFinalize(volume);
        } catch (destroyErr) {
          console.error(
            `CRITICAL: Failed to destroy volume ${volume.id} after admin billing failure:`,
            destroyErr,
          );
          try {
            await query(
              `UPDATE volumes SET status = 'failed', updated_at = NOW() WHERE id = $1`,
              [volume.id],
            );
          } catch {}
        }
        res.status(402).json({
          error:
            "Insufficient wallet balance to fund the first billing hour. The volume was not kept.",
          code: "INITIAL_BILLING_FAILED",
          required: hourlyRate,
        });
        return;
      }

      await logActivity({
        userId: (req as any).user?.id,
        organizationId: organization_id,
        eventType: "volume.created",
        entityType: "volumes",
        entityId: volume.id,
        message: `Volume ${label} (${size_gb}GB) created (admin on behalf)`,
        status: "success",
      });

      res.status(201).json({
        volume,
        billing: {
          success: billingSuccess,
          hourlyRate,
          message: `Initial billing of $${hourlyRate.toFixed(6)}/hour processed successfully`,
        },
      });
    } catch (err: any) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "create volume");
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

/**
 * PUT /api/admin/volume-billing/volumes/:id/resize
 * Grow-only resize. Body: { size_gb }.
 */
router.put(
  "/volumes/:id/resize",
  [param("id").isUUID(), body("size_gb").isInt({ min: 1 })],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const { id } = req.params;
      const newSize = Number(req.body.size_gb);

      const volume = await fetchVolume(id);
      if (!volume) {
        res.status(404).json({ error: "Volume not found" });
        return;
      }
      if (volume.status === "deleted") {
        res.status(400).json({ error: "Volume is deleted" });
        return;
      }

      const cfg = await getVolumePricing();
      if (newSize > cfg.max_size_gb) {
        res
          .status(400)
          .json({ error: `Maximum volume size is ${cfg.max_size_gb} GB` });
        return;
      }

      const updated = await resizeVolumeGrow(volume, newSize);

      await logActivity({
        userId: (req as any).user?.id,
        organizationId: volume.organization_id,
        eventType: "volume.resized",
        entityType: "volumes",
        entityId: id,
        message: `Volume ${volume.label} resized ${volume.size_gb}GB to ${newSize}GB (admin)`,
        status: "success",
      });

      res.json({ volume: updated });
    } catch (err: any) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "resize volume");
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

/**
 * DELETE /api/admin/volume-billing/volumes/:id
 * Detach + provider-delete + final partial bill + mark deleted.
 */
router.delete("/volumes/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const volume = await fetchVolume(id);
    if (!volume) {
      res.status(404).json({ error: "Volume not found" });
      return;
    }
    if (volume.status === "deleted") {
      res.status(400).json({ error: "Volume already deleted" });
      return;
    }

    await deleteVolumeFinalize(volume);

    await logActivity({
      userId: (req as any).user?.id,
      organizationId: volume.organization_id,
      eventType: "volume.deleted",
      entityType: "volumes",
      entityId: id,
      message: `Volume ${volume.label} deleted (admin)`,
      status: "success",
    });

    res.json({ success: true });
  } catch (err: any) {
    const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "delete volume");
    res.status(structured.statusCode).json({ error: structured.message });
  }
});

/**
 * POST /api/admin/volume-billing/volumes/:id/detach
 * Cross-org detach. Reuses the race-aware `detachVolume()` helper. The volume
 * becomes portable; billing continues; admin can re-attach to any VPS in the
 * same region via the matching POST .../attach route.
 */
router.post("/volumes/:id/detach", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const volume = await fetchVolume(id);
    if (!volume) {
      res.status(404).json({ error: "Volume not found" });
      return;
    }
    if (volume.status === "deleted") {
      res.status(400).json({ error: "Volume is deleted" });
      return;
    }
    if (!volume.vps_id) {
      res.status(400).json({ error: "Volume is already detached" });
      return;
    }

    const updated = await detachVolume(volume);

    await logActivity({
      userId: (req as any).user?.id,
      organizationId: volume.organization_id,
      eventType: "volume.detached",
      entityType: "volumes",
      entityId: id,
      message: `Volume ${volume.label} detached (admin)`,
      status: "success",
    });

    res.json({ volume: updated });
  } catch (err: any) {
    if (err instanceof ValidationFailure) {
      res.status(400).json({ error: err.message });
      return;
    }
    const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "detach volume");
    res.status(structured.statusCode).json({ error: structured.message });
  }
});

/**
 * POST /api/admin/volume-billing/volumes/:id/attach
 * Cross-org attach. Body: { vps_id }. Looks up the target VPS, validates
 * region match, and attaches. Useful when an admin needs to reassign a
 * portable volume to a different customer's VPS.
 */
router.post(
  "/volumes/:id/attach",
  [param("id").isUUID(), body("vps_id").isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const { id } = req.params;
      const { vps_id } = req.body;

      const volume = await fetchVolume(id);
      if (!volume) {
        res.status(404).json({ error: "Volume not found" });
        return;
      }
      if (volume.status === "deleted") {
        res.status(400).json({ error: "Volume is deleted" });
        return;
      }

      const vpsRes = await query(
        `SELECT id, provider_instance_id,
                configuration::jsonb->>'region' AS region
         FROM vps_instances
         WHERE id = $1`,
        [vps_id],
      );
      const vps = vpsRes.rows[0];
      if (!vps) {
        res.status(404).json({ error: "Target VPS not found" });
        return;
      }
      const providerInstanceId = toProviderInstanceId(vps.provider_instance_id);
      if (providerInstanceId === null) {
        res
          .status(400)
          .json({ error: "Target VPS is missing provider reference" });
        return;
      }

      const updated = await attachVolume(volume, vps, providerInstanceId);

      await logActivity({
        userId: (req as any).user?.id,
        organizationId: volume.organization_id,
        eventType: "volume.attached",
        entityType: "volumes",
        entityId: id,
        message: `Volume ${volume.label} attached to ${vps.id} (admin)`,
        status: "success",
      });

      res.json({ volume: updated });
    } catch (err: any) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "attach volume");
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

/**
 * GET /api/admin/volume-billing/volumes/:id/billing
 * Billing audit history for a single volume.
 */
router.get("/volumes/:id/billing", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { start_date, end_date } = req.query;

    let dateFilter = "";
    const values: any[] = [id];

    if (start_date && end_date) {
      dateFilter = " AND billing_period_start >= $2 AND billing_period_end <= $3";
      values.push(start_date, end_date);
    }

    const result = await query(
      `SELECT vb.id, vb.volume_id, vb.organization_id, vb.size_gb,
              vb.price_per_gb_hour, vb.hours_billed, vb.total_amount,
              vb.billing_period_start, vb.billing_period_end, vb.status,
              vb.payment_transaction_id, vb.metadata, vb.created_at,
              v.label as volume_label, v.provider_volume_id
       FROM volume_billing vb
       JOIN volumes v ON v.id = vb.volume_id
       WHERE vb.volume_id = $1 ${dateFilter}
       ORDER BY vb.billing_period_start DESC`,
      values,
    );

    const summary = await query(
      `SELECT COALESCE(SUM(CASE WHEN status='billed' THEN total_amount ELSE 0 END), 0) as total_charges,
              COALESCE(SUM(CASE WHEN status='billed' THEN hours_billed * size_gb ELSE 0 END), 0) as total_gb_hours,
              COUNT(DISTINCT vb.volume_id) as volume_count,
              COUNT(*) FILTER (WHERE status = 'failed') as failed_count
       FROM volume_billing vb
       WHERE vb.volume_id = $1 ${dateFilter}`,
      values,
    );

    res.json({
      billing_records: result.rows || [],
      summary: summary.rows[0] || {},
    });
  } catch (err: any) {
    console.error("Error fetching volume billing:", err);
    res.status(500).json({ error: "Failed to fetch volume billing" });
  }
});

/**
 * GET /api/admin/volume-billing/volumes/overview
 * Global stats across all orgs.
 */
router.get("/volumes/overview", async (_req: Request, res: Response) => {
  try {
    const pricing = await getVolumePricing();
    const [volumeCount, activeVolumes, totalCapacity, byStatus, byOrg] =
      await Promise.all([
        query("SELECT COUNT(*) as total FROM volumes WHERE status <> 'deleted'"),
        query("SELECT COUNT(*) as active FROM volumes WHERE status = 'active'"),
        query(
          "SELECT COALESCE(SUM(size_gb), 0) as total_gb FROM volumes WHERE status <> 'deleted'",
        ),
        query(
          `SELECT status, COUNT(*) as count, COALESCE(SUM(size_gb), 0) as total_gb
           FROM volumes WHERE status <> 'deleted' GROUP BY status`,
        ),
        query(
          `SELECT o.id, o.name, COUNT(v.id) as volume_count,
                  COALESCE(SUM(v.size_gb), 0) as total_gb
           FROM organizations o
           LEFT JOIN volumes v ON v.organization_id = o.id AND v.status <> 'deleted'
           GROUP BY o.id, o.name
           ORDER BY total_gb DESC`,
        ),
      ]);

    res.json({
      stats: {
        total_volumes: parseInt(volumeCount.rows[0]?.total || "0"),
        active_volumes: parseInt(activeVolumes.rows[0]?.active || "0"),
        total_capacity_gb: parseInt(totalCapacity.rows[0]?.total_gb || "0"),
      },
      by_status: byStatus.rows || [],
      by_organization: byOrg.rows || [],
      pricing,
    });
  } catch (err: any) {
    console.error("Error fetching volume overview:", err);
    res.status(500).json({ error: "Failed to fetch volume overview" });
  }
});

export default router;
