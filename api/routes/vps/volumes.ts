/**
 * Customer VPS Volume Routes
 *
 * Mounted at `/api/vps/:id/volumes` via the vps router, so all requests are
 * org-scoped (`authenticateToken` + `requireOrganization` run on the parent
 * router). The `resolveVpsContext` helper enforces per-row organization
 * membership using the same pattern as `routes/vps/disks.ts`.
 *
 * Pricing is read live from `volume_pricing` so admin changes propagate
 * immediately. Volumes are billed from creation until deletion by the hourly
 * cron (VolumeBillingService), matching how Linode bills the platform.
 */

import { Router, type Request, type Response } from "express";
import { body, param, validationResult } from "express-validator";
import { query, transaction } from "../../lib/database.js";
import { handleProviderError } from "../../lib/errorHandling.js";
import { logActivity } from "../../services/activityLogger.js";
import { RoleService } from "../../services/roles.js";
import {
  getVolumePricing,
  customerRates,
  volumeHourlyCost,
  volumeMonthlyCost,
} from "../../services/volumePricingService.js";
import {
  attachVolume,
  createAttachedVolume,
  deleteVolumeFinalize,
  detachVolume,
  fetchVolume,
  reconcileOrphanVolumes,
  resizeVolumeGrow,
  toProviderInstanceId,
  validateNewVolume,
  ValidationFailure,
  VOLUME_PROVIDER_TYPE,
  type VolumeRow,
} from "../../services/volumeHelpers.js";
import { VolumeBillingService } from "../../services/volumeBillingService.js";
import { perGbHourlyRate } from "../../services/volumePricingService.js";

const router = Router();

interface VpsContext {
  row: {
    id: string;
    organization_id: string;
    provider_instance_id: string | number;
    region: string | undefined;
    label: string;
  };
  providerInstanceId: number;
  user: { id: string; role: string; organizationId: string };
}

/**
 * Resolve the VPS for a request, enforcing org membership for non-admins and
 * the requested VPS permission. Returns the instance row or null (with a
 * response already sent).
 */
async function resolveVpsContext(
  req: Request,
  res: Response,
  permission: "vps_manage" | "vps_view" = "vps_manage",
): Promise<VpsContext | null> {
  const { id } = req.params;
  const user = (req as any).user;
  const userId = user.id;
  const userRole = user.role;
  const organizationId = user.organizationId;

  if (userRole !== "admin") {
    const hasPermission = await RoleService.checkPermission(
      userId,
      organizationId,
      permission,
    );
    if (!hasPermission) {
      res
        .status(403)
        .json({ error: "Insufficient permissions", required: permission });
      return null;
    }
  }

  let rowRes;
  if (userRole === "admin") {
    rowRes = await query(
      `SELECT id,
              organization_id,
              label,
              provider_instance_id,
              configuration::jsonb->>'region' AS region
       FROM vps_instances
       WHERE id = $1
         AND COALESCE(configuration->>'billingMode', '') <> 'platform_included'`,
      [id],
    );
  } else {
    rowRes = await query(
      `SELECT id,
              organization_id,
              label,
              provider_instance_id,
              configuration::jsonb->>'region' AS region
       FROM vps_instances
       WHERE id = $1 AND organization_id = $2
         AND COALESCE(configuration->>'billingMode', '') <> 'platform_included'`,
      [id, organizationId],
    );
  }

  if (rowRes.rows.length === 0) {
    res.status(404).json({ error: "Instance not found" });
    return null;
  }

  const row = rowRes.rows[0];
  const providerInstanceId = toProviderInstanceId(row.provider_instance_id);
  if (providerInstanceId === null) {
    res.status(400).json({ error: "Instance is missing provider reference" });
    return null;
  }

  return {
    row,
    providerInstanceId,
    user: { id: userId, role: userRole, organizationId },
  };
}

/**
 * Decorate a volume row with its computed customer cost at current pricing.
 */
function decorateVolume(volume: VolumeRow, cfg: Awaited<ReturnType<typeof getVolumePricing>>) {
  return {
    ...volume,
    monthly_price: volumeMonthlyCost(volume.size_gb, cfg),
    hourly_price_computed: volumeHourlyCost(volume.size_gb, cfg),
  };
}

/**
 * GET /api/vps/volumes
 * Cross-VPS list of all volumes in the caller's organization. Powers the
 * /dashboard/volumes page. Detached volumes group at the bottom.
 *
 * Registered before `GET /:id/volumes` so the literal `/volumes` path matches
 * first (Express path params don't beat a literal segment at the same depth).
 */
router.get("/volumes", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const organizationId = user?.organizationId;

    if (!organizationId) {
      res.status(403).json({ error: "Organization context required" });
      return;
    }

    // Lazily reconcile DB rows against the canonical Linode volume set so
    // phantoms (rows whose upstream volume was deleted directly on the
    // provider) stop appearing. Best-effort — failures don't block the list.
    await reconcileOrphanVolumes(organizationId);

    const cfg = await getVolumePricing();
    const rates = customerRates(cfg);

    const result = await query(
      `SELECT v.id, v.organization_id, v.vps_id, v.provider_volume_id,
              v.label, v.region, v.size_gb, v.status,
              v.filesystem_path, v.encryption_enabled, v.hourly_price,
              v.last_billed_at, v.created_at, v.updated_at,
              vi.label AS vps_label,
              ps.id AS platform_server_id,
              ps.label AS platform_server_label,
              CASE WHEN ps.id IS NOT NULL THEN 'platform' ELSE 'vps' END AS target_kind
       FROM volumes v
       LEFT JOIN vps_instances vi ON vi.id = v.vps_id
       LEFT JOIN platform_servers ps
         ON ps.vps_instance_id = v.vps_id AND ps.status <> 'destroyed'
       WHERE v.organization_id = $1 AND v.status <> 'deleted'
       ORDER BY (v.vps_id IS NULL) DESC, COALESCE(ps.label, vi.label) ASC, v.label ASC`,
      [organizationId],
    );

    const volumes = (result.rows as VolumeRow[]).map((v) => decorateVolume(v, cfg));

    res.json({
      volumes,
      pricing: {
        is_active: cfg.is_active,
        per_gb_month: rates.per_gb_month,
        per_gb_hour: rates.per_gb_hour,
        min_size_gb: cfg.min_size_gb,
        max_size_gb: cfg.max_size_gb,
        max_volumes_per_provider: cfg.max_volumes_per_provider,
        current_count: volumes.length,
      },
    });
  } catch (err: any) {
    console.error("Error listing cross-VPS volumes:", err);
    res.status(500).json({ error: "Failed to list volumes" });
  }
});

/**
 * DELETE /api/vps/volumes/:volId
 * Cross-VPS delete — works for attached OR detached volumes. Powers the
 * `/volumes` page Delete button, which previously routed through
 * `DELETE /:id/volumes/:volId` (a per-VPS route that 404s for detached
 * volumes whose vps_id is null).
 *
 * Org-scoped; non-admins need `vps_manage`. `deleteVolumeFinalize` detaches
 * (if attached), provider-deletes, settles the final partial bill, and marks
 * the row deleted.
 *
 * Registered alongside the cross-VPS `GET /volumes` list route. Different
 * segment depth from `DELETE /:id/volumes/:volId` → no Express conflict.
 */
router.delete("/volumes/:volId", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const organizationId = user?.organizationId;
    if (!organizationId) {
      res.status(403).json({ error: "Organization context required" });
      return;
    }
    if (user.role !== "admin") {
      const ok = await RoleService.checkPermission(
        user.id,
        organizationId,
        "vps_manage",
      );
      if (!ok) {
        res
          .status(403)
          .json({ error: "Insufficient permissions", required: "vps_manage" });
        return;
      }
    }

    const { volId } = req.params;
    const volRes = await query(
      `SELECT v.*, vi.label AS vps_label
       FROM volumes v
       LEFT JOIN vps_instances vi ON vi.id = v.vps_id
       WHERE v.id = $1 AND v.organization_id = $2`,
      [volId, organizationId],
    );
    const volume = volRes.rows[0] as (VolumeRow & {
      vps_label: string | null;
    }) | undefined;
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
      userId: user.id,
      organizationId,
      eventType: "volume.deleted",
      entityType: "volumes",
      entityId: volId,
      message: volume.vps_id
        ? `Volume ${volume.label} deleted from instance ${volume.vps_label ?? "unknown"}`
        : `Volume ${volume.label} deleted (was detached)`,
      status: "success",
      // vps_id is null for detached volumes → this event won't surface on a
      // specific VPS Activity feed (correct); it still appears on /activity.
      metadata: { vps_id: volume.vps_id },
      suppressNotification: true,
    });

    res.json({ success: true });
  } catch (err: any) {
    const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "delete volume");
    res.status(structured.statusCode).json({ error: structured.message });
  }
});

/**
 * POST /api/vps/volumes/:volId/resize
 * Cross-VPS grow-only resize — works for attached OR detached volumes.
 * Mirrors `POST /:id/volumes/:volId/resize` but is volume-centric so the
 * `/volumes` page can resize detached volumes too. Body: { size_gb }
 */
router.post(
  "/volumes/:volId/resize",
  [param("volId").isUUID(), body("size_gb").isInt({ min: 1 })],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const user = (req as any).user;
      const organizationId = user?.organizationId;
      if (!organizationId) {
        res.status(403).json({ error: "Organization context required" });
        return;
      }
      if (user.role !== "admin") {
        const ok = await RoleService.checkPermission(
          user.id,
          organizationId,
          "vps_manage",
        );
        if (!ok) {
          res
            .status(403)
            .json({ error: "Insufficient permissions", required: "vps_manage" });
          return;
        }
      }

      const { volId } = req.params;
      const newSize = Number(req.body.size_gb);

      const volRes = await query(
        `SELECT * FROM volumes WHERE id = $1 AND organization_id = $2`,
        [volId, organizationId],
      );
      const volume = volRes.rows[0] as VolumeRow | undefined;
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
        userId: user.id,
        organizationId,
        eventType: "volume.resized",
        entityType: "volumes",
        entityId: volId,
        message: `Volume ${volume.label} resized ${volume.size_gb}GB to ${newSize}GB`,
        status: "success",
        metadata: { vps_id: volume.vps_id },
        suppressNotification: true,
      });

      res.json({ volume: decorateVolume(updated, cfg) });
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
 * GET /api/vps/:id/volumes
 * List all volumes attached to this VPS, with live pricing.
 */
router.get("/:id/volumes", async (req: Request, res: Response) => {
  try {
    const ctx = await resolveVpsContext(req, res, "vps_view");
    if (!ctx) return;

    const cfg = await getVolumePricing();
    const rates = customerRates(cfg);

    const result = await query(
      `SELECT * FROM volumes
       WHERE vps_id = $1 AND organization_id = $2 AND status <> 'deleted'
       ORDER BY created_at ASC`,
      [ctx.row.id, ctx.row.organization_id],
    );

    const volumes = (result.rows as VolumeRow[]).map((v) =>
      decorateVolume(v, cfg),
    );

    res.json({
      volumes,
      pricing: {
        is_active: cfg.is_active,
        per_gb_month: rates.per_gb_month,
        per_gb_hour: rates.per_gb_hour,
        min_size_gb: cfg.min_size_gb,
        max_size_gb: cfg.max_size_gb,
        max_volumes_per_provider: cfg.max_volumes_per_provider,
        current_count: volumes.length,
      },
    });
  } catch (err: any) {
    console.error("Error listing volumes:", err);
    res.status(500).json({ error: "Failed to list volumes" });
  }
});

/**
 * POST /api/vps/:id/volumes
 * Create and attach a new volume on this VPS.
 * Body: { label, size_gb, encryption_enabled }
 */
router.post(
  "/:id/volumes",
  [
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
      const ctx = await resolveVpsContext(req, res, "vps_manage");
      if (!ctx) return;

      const { label, size_gb, encryption_enabled } = req.body;
      const region = ctx.row.region?.trim();
      if (!region) {
        res.status(400).json({ error: "Instance is missing a region" });
        return;
      }

      const countRes = await query(
        `SELECT COUNT(*)::int AS count FROM volumes
         WHERE vps_id = $1 AND organization_id = $2 AND status <> 'deleted'`,
        [ctx.row.id, ctx.row.organization_id],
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
      // observe is the same balance `VolumeBillingService.chargeVolumeCreation`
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
          [ctx.row.organization_id],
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
          organizationId: ctx.row.organization_id,
          vpsId: ctx.row.id,
          label,
          sizeGb: Number(size_gb),
          encryptionEnabled: Boolean(encryption_enabled),
        },
        ctx.providerInstanceId,
        region,
      );

      // Charge the first hour at creation time. Failure rolls back the
      // provider volume — never return 201 with an unfunded volume.
      let billingSuccess = false;
      try {
        billingSuccess = await VolumeBillingService.chargeVolumeCreation(
          ctx.row.organization_id,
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
          `Volume billing failed for ${label} (${volume.id}) — rolling back provider volume`,
        );
        try {
          await deleteVolumeFinalize(volume);
        } catch (destroyErr) {
          console.error(
            `CRITICAL: Failed to destroy volume ${volume.id} after billing failure:`,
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
        userId: ctx.user.id,
        organizationId: ctx.row.organization_id,
        eventType: "volume.created",
        entityType: "volumes",
        entityId: volume.id,
        message: `Volume ${label} (${size_gb}GB) created on instance ${ctx.row.label}`,
        status: "success",
        // Pin to this VPS so the event stays attributed even after the volume
        // is later detached/deleted (which nulls volumes.vps_id before logging).
        metadata: { vps_id: ctx.row.id },
        suppressNotification: false,
      });

      res.status(201).json({
        volume: decorateVolume(volume, cfg),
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
 * POST /api/vps/:id/volumes/:volId/resize
 * Grow-only resize. Body: { size_gb }
 */
router.post(
  "/:id/volumes/:volId/resize",
  [
    param("volId").isUUID(),
    body("size_gb").isInt({ min: 1 }),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const ctx = await resolveVpsContext(req, res, "vps_manage");
      if (!ctx) return;

      const { volId } = req.params;
      const newSize = Number(req.body.size_gb);

      const volume = await fetchVolume(volId, ctx.row.organization_id);
      if (!volume) {
        res.status(404).json({ error: "Volume not found" });
        return;
      }
      if (volume.vps_id !== ctx.row.id) {
        res.status(404).json({ error: "Volume not found" });
        return;
      }
      if (volume.status === "deleted") {
        res.status(400).json({ error: "Volume is deleted" });
        return;
      }
      if (volume.status === "suspended") {
        res.status(400).json({
          error:
            "Volume is suspended due to insufficient wallet balance. Fund your wallet to resume billing, then try again.",
          code: "VOLUME_SUSPENDED",
        });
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
        userId: ctx.user.id,
        organizationId: ctx.row.organization_id,
        eventType: "volume.resized",
        entityType: "volumes",
        entityId: volId,
        message: `Volume ${volume.label} resized ${volume.size_gb}GB to ${newSize}GB`,
        status: "success",
        metadata: { vps_id: ctx.row.id },
        suppressNotification: true,
      });

      res.json({ volume: decorateVolume(updated, cfg) });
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
 * DELETE /api/vps/:id/volumes/:volId
 * Detach + provider-delete + final partial bill + mark deleted.
 */
router.delete("/:id/volumes/:volId", async (req: Request, res: Response) => {
  try {
    const ctx = await resolveVpsContext(req, res, "vps_manage");
    if (!ctx) return;

    const { volId } = req.params;

    const volume = await fetchVolume(volId, ctx.row.organization_id);
    if (!volume) {
      res.status(404).json({ error: "Volume not found" });
      return;
    }
    if (volume.vps_id !== ctx.row.id) {
      res.status(404).json({ error: "Volume not found" });
      return;
    }
    if (volume.status === "deleted") {
      res.status(400).json({ error: "Volume already deleted" });
      return;
    }

    await deleteVolumeFinalize(volume);

    await logActivity({
      userId: ctx.user.id,
      organizationId: ctx.row.organization_id,
      eventType: "volume.deleted",
      entityType: "volumes",
      entityId: volId,
      message: `Volume ${volume.label} deleted from instance ${ctx.row.label}`,
      status: "success",
      metadata: { vps_id: ctx.row.id },
      suppressNotification: true,
    });

    res.json({ success: true });
  } catch (err: any) {
    const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, "delete volume");
    res.status(structured.statusCode).json({ error: structured.message });
  }
});

/**
 * POST /api/vps/:id/volumes/:volId/detach
 * Detach the volume from this VPS without deleting it. The volume becomes
 * portable — billable, but not attached to any instance — and can be
 * re-attached via POST /:id/volumes/attach on another instance in the same
 * region.
 *
 * Uses the race-aware `detachVolume()` helper which polls Linode for the
 * detach to fully transition (POST /volumes/{id}/detach returns 200 {}).
 */
router.post("/:id/volumes/:volId/detach", async (req: Request, res: Response) => {
  try {
    const ctx = await resolveVpsContext(req, res, "vps_manage");
    if (!ctx) return;

    const { volId } = req.params;

    const volume = await fetchVolume(volId, ctx.row.organization_id);
    if (!volume) {
      res.status(404).json({ error: "Volume not found" });
      return;
    }
    if (volume.vps_id !== ctx.row.id) {
      res.status(404).json({ error: "Volume not found" });
      return;
    }
    if (volume.status === "deleted") {
      res.status(400).json({ error: "Volume is deleted" });
      return;
    }

    const updated = await detachVolume(volume);

    await logActivity({
      userId: ctx.user.id,
      organizationId: ctx.row.organization_id,
      eventType: "volume.detached",
      entityType: "volumes",
      entityId: volId,
      message: `Volume ${volume.label} detached from instance ${ctx.row.label}`,
      status: "success",
      metadata: { vps_id: ctx.row.id },
      suppressNotification: false,
    });

    const cfg = await getVolumePricing();
    res.json({ volume: decorateVolume(updated, cfg) });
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
 * POST /api/vps/:id/volumes/attach
 * Attach a (detached) volume to this VPS. Body: { volume_id }.
 *
 * URL identifies the target VPS; the volume being attached is a parameter
 * in the body. This shape avoids overloading `:volId` (which elsewhere
 * means "an existing association between this VPS and this volume").
 *
 * Re-attach is region-scoped: Linode Block Storage can only attach to
 * instances in the same region. `attachVolume()` pre-validates and returns
 * a clean 400 on mismatch.
 */
router.post(
  "/:id/volumes/attach",
  [body("volume_id").isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    try {
      const ctx = await resolveVpsContext(req, res, "vps_manage");
      if (!ctx) return;

      const volumeId = String(req.body.volume_id);
      const volume = await fetchVolume(volumeId, ctx.row.organization_id);
      if (!volume) {
        res.status(404).json({ error: "Volume not found" });
        return;
      }
      if (volume.status === "deleted") {
        res.status(400).json({ error: "Volume is deleted" });
        return;
      }
      if (volume.status === "suspended") {
        res.status(400).json({
          error:
            "Volume is suspended due to insufficient wallet balance. Fund your wallet to resume billing, then try again.",
          code: "VOLUME_SUSPENDED",
        });
        return;
      }

      const updated = await attachVolume(volume, ctx.row, ctx.providerInstanceId);

      await logActivity({
        userId: ctx.user.id,
        organizationId: ctx.row.organization_id,
        eventType: "volume.attached",
        entityType: "volumes",
        entityId: volumeId,
        message: `Volume ${volume.label} attached to instance ${ctx.row.label}`,
        status: "success",
        metadata: { vps_id: ctx.row.id },
        suppressNotification: false,
      });

      const cfg = await getVolumePricing();
      res.json({ volume: decorateVolume(updated, cfg) });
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

export default router;
