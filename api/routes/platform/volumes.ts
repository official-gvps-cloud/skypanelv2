import { Router, type Request, type Response } from 'express';
import { body, param, validationResult } from 'express-validator';
import { authenticateToken, requireOrganization, type AuthenticatedRequest } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import { query, transaction } from '../../lib/database.js';
import { handleProviderError } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import { getOrgServer, getServerForViewer, PlatformAppError } from '../../services/platformAppService.js';
import { VolumeBillingService } from '../../services/volumeBillingService.js';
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
} from '../../services/volumeHelpers.js';
import {
  customerRates,
  getVolumePricing,
  perGbHourlyRate,
  volumeHourlyCost,
  volumeMonthlyCost,
} from '../../services/volumePricingService.js';

const router = Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

const VOLUME_LIST_SELECT = `
  SELECT v.id, v.organization_id, v.vps_id, v.provider_volume_id,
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
`;

interface PlatformVolumeContext {
  server: {
    id: string;
    organization_id: string;
    label: string;
    status: string;
    region: string;
    vps_instance_id: string;
    provider_instance_id: string | number;
  };
  providerInstanceId: number;
  user: { id: string; organizationId: string };
}

function decorateVolume(volume: VolumeRow, cfg: Awaited<ReturnType<typeof getVolumePricing>>) {
  return {
    ...volume,
    monthly_price: volumeMonthlyCost(volume.size_gb, cfg),
    hourly_price_computed: volumeHourlyCost(volume.size_gb, cfg),
  };
}

async function resolvePlatformVolumeContext(
  req: Request,
  res: Response,
  opts: { viewer?: boolean } = {},
): Promise<PlatformVolumeContext | null> {
  try {
    const user = (req as AuthenticatedRequest).user!;
    // `viewer` marks read-only routes: admins may resolve any org's server.
    // Volume mutations always resolve org-scoped.
    const server = opts.viewer
      ? await getServerForViewer(req.params.id, user)
      : await getOrgServer(req.params.id, user.organizationId!);
    if (server.status === 'provisioning') {
      res.status(409).json({ error: 'Server is still provisioning' });
      return null;
    }
    if (!server.vps_instance_id || !server.provider_instance_id) {
      res.status(409).json({ error: 'Server is not provisioned yet' });
      return null;
    }
    const providerInstanceId = toProviderInstanceId(server.provider_instance_id);
    if (providerInstanceId === null) {
      res.status(409).json({ error: 'Server is missing a provider reference' });
      return null;
    }
    const region = String(server.region || '').trim();
    if (!region) {
      res.status(400).json({ error: 'Server is missing a region' });
      return null;
    }
    return {
      server: {
        id: server.id,
        organization_id: server.organization_id,
        label: server.label,
        status: server.status,
        region,
        vps_instance_id: server.vps_instance_id,
        provider_instance_id: server.provider_instance_id,
      },
      providerInstanceId,
      user: { id: user.id, organizationId: user.organizationId! },
    };
  } catch (error) {
    if (error instanceof PlatformAppError) {
      res.status(error.statusCode).json({ error: error.message });
      return null;
    }
    throw error;
  }
}

router.get('/volumes', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    await reconcileOrphanVolumes(organizationId);
    const cfg = await getVolumePricing();
    const rates = customerRates(cfg);
    const result = await query(
      `${VOLUME_LIST_SELECT}
       WHERE v.organization_id = $1 AND v.status <> 'deleted'
       ORDER BY (v.vps_id IS NULL) DESC, COALESCE(ps.label, vi.label) ASC, v.label ASC`,
      [organizationId],
    );
    const volumes = result.rows.map((v) => decorateVolume(v, cfg));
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
  } catch (err) {
    console.error('Error listing App Platform volumes:', err);
    res.status(500).json({ error: 'Failed to list volumes' });
  }
});

router.delete(
  '/volumes/:volId',
  requirePlatformPermission('platform_manage'),
  [param('volId').isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
      const volRes = await query(
        `${VOLUME_LIST_SELECT} WHERE v.id = $1 AND v.organization_id = $2`,
        [req.params.volId, organizationId],
      );
      const volume = volRes.rows[0];
      if (!volume) {
        res.status(404).json({ error: 'Volume not found' });
        return;
      }
      if (volume.status === 'deleted') {
        res.status(400).json({ error: 'Volume already deleted' });
        return;
      }
      await deleteVolumeFinalize(volume);
      await logActivity({
        userId: (req as AuthenticatedRequest).user!.id,
        organizationId,
        eventType: 'volume.deleted',
        entityType: 'volumes',
        entityId: volume.id,
        message: volume.vps_id
          ? `Volume ${volume.label} deleted from ${volume.platform_server_label || volume.vps_label || 'instance'}`
          : `Volume ${volume.label} deleted (was detached)`,
        status: 'success',
        metadata: {
          vps_id: volume.vps_id,
          platform_server_id: volume.platform_server_id || null,
        },
        suppressNotification: true,
      });
      res.json({ success: true });
    } catch (err) {
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'delete volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

router.post(
  '/volumes/:volId/resize',
  requirePlatformPermission('platform_manage'),
  [param('volId').isUUID(), body('size_gb').isInt({ min: 1 })],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
      const volume = await fetchVolume(req.params.volId, organizationId);
      if (!volume) {
        res.status(404).json({ error: 'Volume not found' });
        return;
      }
      if (volume.status === 'deleted') {
        res.status(400).json({ error: 'Volume is deleted' });
        return;
      }
      const newSize = Number(req.body.size_gb);
      const cfg = await getVolumePricing();
      if (newSize > cfg.max_size_gb) {
        res.status(400).json({ error: `Maximum volume size is ${cfg.max_size_gb} GB` });
        return;
      }
      const updated = await resizeVolumeGrow(volume, newSize);
      const attached = (await query(
        `SELECT id FROM platform_servers WHERE vps_instance_id = $1 AND status <> 'destroyed' LIMIT 1`,
        [volume.vps_id],
      )).rows[0];
      await logActivity({
        userId: (req as AuthenticatedRequest).user!.id,
        organizationId,
        eventType: 'volume.resized',
        entityType: 'volumes',
        entityId: volume.id,
        message: `Volume ${volume.label} resized ${volume.size_gb}GB to ${newSize}GB`,
        status: 'success',
        metadata: {
          vps_id: volume.vps_id,
          platform_server_id: attached?.id || null,
        },
        suppressNotification: true,
      });
      res.json({ volume: decorateVolume(updated, cfg) });
    } catch (err) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'resize volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

router.get('/servers/:id/volumes', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const ctx = await resolvePlatformVolumeContext(req, res, { viewer: true });
    if (!ctx) return;
    const cfg = await getVolumePricing();
    const rates = customerRates(cfg);
    const result = await query(
      `${VOLUME_LIST_SELECT}
       WHERE v.vps_id = $1 AND v.organization_id = $2 AND v.status <> 'deleted'
       ORDER BY v.created_at ASC`,
      [ctx.server.vps_instance_id, ctx.server.organization_id],
    );
    const volumes = result.rows.map((v) => decorateVolume(v, cfg));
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
  } catch (err) {
    console.error('Error listing App Platform server volumes:', err);
    res.status(500).json({ error: 'Failed to list volumes' });
  }
});

router.post(
  '/servers/:id/volumes',
  requirePlatformPermission('platform_manage'),
  [
    body('label').isString().trim().isLength({ min: 1, max: 255 }),
    body('size_gb').isInt({ min: 1 }),
    body('encryption_enabled').optional().isBoolean(),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const ctx = await resolvePlatformVolumeContext(req, res);
      if (!ctx) return;
      const { label, size_gb, encryption_enabled } = req.body;
      const countRes = await query(
        `SELECT COUNT(*)::int AS count FROM volumes
         WHERE vps_id = $1 AND organization_id = $2 AND status <> 'deleted'`,
        [ctx.server.vps_instance_id, ctx.server.organization_id],
      );
      const currentCount = countRes.rows[0]?.count ?? 0;
      const validationError = await validateNewVolume(Number(size_gb), currentCount);
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

      const cfg = await getVolumePricing();
      const hourlyRate = Number((perGbHourlyRate(cfg) * Number(size_gb)).toFixed(8));
      type WalletCheck = { kind: 'insufficient'; required: number; available: number };
      let walletCheck: WalletCheck | null = null;
      await transaction(async (client) => {
        const walletResult = await client.query(
          'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          [ctx.server.organization_id],
        );
        if (walletResult.rows.length === 0) {
          walletCheck = { kind: 'insufficient', required: hourlyRate, available: 0 };
          throw new Error('__insufficient_balance__');
        }
        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < hourlyRate) {
          walletCheck = { kind: 'insufficient', required: hourlyRate, available: currentBalance };
          throw new Error('__insufficient_balance__');
        }
      }).catch((err) => {
        if (err instanceof Error && err.message === '__insufficient_balance__') return;
        throw err;
      });
      if (walletCheck) {
        res.status(400).json({
          error: `Insufficient wallet balance. Required: $${hourlyRate.toFixed(6)}, Available: $${walletCheck.available.toFixed(6)}. Please add funds to your wallet.`,
          code: 'INSUFFICIENT_BALANCE',
          required: walletCheck.required,
          available: walletCheck.available,
        });
        return;
      }

      const volume = await createAttachedVolume(
        {
          organizationId: ctx.server.organization_id,
          vpsId: ctx.server.vps_instance_id,
          label,
          sizeGb: Number(size_gb),
          encryptionEnabled: Boolean(encryption_enabled),
        },
        ctx.providerInstanceId,
        ctx.server.region,
      );

      let billingSuccess = false;
      try {
        billingSuccess = await VolumeBillingService.chargeVolumeCreation(
          ctx.server.organization_id,
          volume.id,
          label,
          Number(size_gb),
          hourlyRate,
        );
      } catch (billingErr) {
        console.error('Error processing App Platform volume creation billing:', billingErr);
        billingSuccess = false;
      }
      if (!billingSuccess) {
        try {
          await deleteVolumeFinalize(volume);
        } catch (destroyErr) {
          console.error(`CRITICAL: Failed to destroy volume ${volume.id} after billing failure:`, destroyErr);
          try {
            await query(`UPDATE volumes SET status = 'failed', updated_at = NOW() WHERE id = $1`, [volume.id]);
          } catch {}
        }
        res.status(402).json({
          error: 'Insufficient wallet balance to fund the first billing hour. The volume was not kept.',
          code: 'INITIAL_BILLING_FAILED',
          required: hourlyRate,
        });
        return;
      }

      await logActivity({
        userId: ctx.user.id,
        organizationId: ctx.server.organization_id,
        eventType: 'volume.created',
        entityType: 'volumes',
        entityId: volume.id,
        message: `Volume ${label} (${size_gb}GB) created on App Platform server ${ctx.server.label}`,
        status: 'success',
        metadata: { vps_id: ctx.server.vps_instance_id, platform_server_id: ctx.server.id },
        suppressNotification: false,
      });
      res.status(201).json({
        volume: {
          ...decorateVolume(volume, cfg),
          platform_server_id: ctx.server.id,
          target_kind: 'platform',
        },
        billing: {
          success: billingSuccess,
          hourlyRate,
          message: `Initial billing of $${hourlyRate.toFixed(6)}/hour processed successfully`,
        },
      });
    } catch (err) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'create volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

router.post(
  '/servers/:id/volumes/attach',
  requirePlatformPermission('platform_manage'),
  [body('volume_id').isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const ctx = await resolvePlatformVolumeContext(req, res);
      if (!ctx) return;
      const volume = await fetchVolume(String(req.body.volume_id), ctx.server.organization_id);
      if (!volume) {
        res.status(404).json({ error: 'Volume not found' });
        return;
      }
      if (volume.status === 'deleted') {
        res.status(400).json({ error: 'Volume is deleted' });
        return;
      }
      if (volume.status === 'suspended') {
        res.status(400).json({
          error: 'Volume is suspended due to insufficient wallet balance. Fund your wallet to resume billing, then try again.',
          code: 'VOLUME_SUSPENDED',
        });
        return;
      }
      const cfg = await getVolumePricing();
      const countRes = await query(
        `SELECT COUNT(*)::int AS count FROM volumes
         WHERE vps_id = $1 AND organization_id = $2 AND status <> 'deleted'`,
        [ctx.server.vps_instance_id, ctx.server.organization_id],
      );
      if ((countRes.rows[0]?.count ?? 0) >= cfg.max_volumes_per_provider && volume.vps_id !== ctx.server.vps_instance_id) {
        res.status(400).json({
          error: `Maximum volumes per instance reached (${cfg.max_volumes_per_provider}).`,
        });
        return;
      }
      const updated = await attachVolume(
        volume,
        {
          id: ctx.server.vps_instance_id,
          provider_instance_id: ctx.server.provider_instance_id,
          region: ctx.server.region,
        },
        ctx.providerInstanceId,
      );
      await logActivity({
        userId: ctx.user.id,
        organizationId: ctx.server.organization_id,
        eventType: 'volume.attached',
        entityType: 'volumes',
        entityId: volume.id,
        message: `Volume ${volume.label} attached to App Platform server ${ctx.server.label}`,
        status: 'success',
        metadata: { vps_id: ctx.server.vps_instance_id, platform_server_id: ctx.server.id },
        suppressNotification: false,
      });
      res.json({
        volume: {
          ...decorateVolume(updated, cfg),
          platform_server_id: ctx.server.id,
          target_kind: 'platform',
        },
      });
    } catch (err) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'attach volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

router.post(
  '/servers/:id/volumes/:volId/detach',
  requirePlatformPermission('platform_manage'),
  [param('volId').isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const ctx = await resolvePlatformVolumeContext(req, res);
      if (!ctx) return;
      const volume = await fetchVolume(req.params.volId, ctx.server.organization_id);
      if (!volume || volume.vps_id !== ctx.server.vps_instance_id) {
        res.status(404).json({ error: 'Volume not found' });
        return;
      }
      if (volume.status === 'deleted') {
        res.status(400).json({ error: 'Volume is deleted' });
        return;
      }
      const updated = await detachVolume(volume);
      await logActivity({
        userId: ctx.user.id,
        organizationId: ctx.server.organization_id,
        eventType: 'volume.detached',
        entityType: 'volumes',
        entityId: volume.id,
        message: `Volume ${volume.label} detached from App Platform server ${ctx.server.label}`,
        status: 'success',
        metadata: { vps_id: ctx.server.vps_instance_id, platform_server_id: ctx.server.id },
        suppressNotification: false,
      });
      const cfg = await getVolumePricing();
      res.json({ volume: decorateVolume(updated, cfg) });
    } catch (err) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'detach volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

router.post(
  '/servers/:id/volumes/:volId/resize',
  requirePlatformPermission('platform_manage'),
  [param('volId').isUUID(), body('size_gb').isInt({ min: 1 })],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const ctx = await resolvePlatformVolumeContext(req, res);
      if (!ctx) return;
      const volume = await fetchVolume(req.params.volId, ctx.server.organization_id);
      if (!volume || volume.vps_id !== ctx.server.vps_instance_id) {
        res.status(404).json({ error: 'Volume not found' });
        return;
      }
      if (volume.status === 'deleted') {
        res.status(400).json({ error: 'Volume is deleted' });
        return;
      }
      if (volume.status === 'suspended') {
        res.status(400).json({
          error: 'Volume is suspended due to insufficient wallet balance. Fund your wallet to resume billing, then try again.',
          code: 'VOLUME_SUSPENDED',
        });
        return;
      }
      const newSize = Number(req.body.size_gb);
      const cfg = await getVolumePricing();
      if (newSize > cfg.max_size_gb) {
        res.status(400).json({ error: `Maximum volume size is ${cfg.max_size_gb} GB` });
        return;
      }
      const updated = await resizeVolumeGrow(volume, newSize);
      await logActivity({
        userId: ctx.user.id,
        organizationId: ctx.server.organization_id,
        eventType: 'volume.resized',
        entityType: 'volumes',
        entityId: volume.id,
        message: `Volume ${volume.label} resized ${volume.size_gb}GB to ${newSize}GB`,
        status: 'success',
        metadata: { vps_id: ctx.server.vps_instance_id, platform_server_id: ctx.server.id },
        suppressNotification: true,
      });
      res.json({ volume: decorateVolume(updated, cfg) });
    } catch (err) {
      if (err instanceof ValidationFailure) {
        res.status(400).json({ error: err.message });
        return;
      }
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'resize volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

router.delete(
  '/servers/:id/volumes/:volId',
  requirePlatformPermission('platform_manage'),
  [param('volId').isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }
    try {
      const ctx = await resolvePlatformVolumeContext(req, res);
      if (!ctx) return;
      const volume = await fetchVolume(req.params.volId, ctx.server.organization_id);
      if (!volume || volume.vps_id !== ctx.server.vps_instance_id) {
        res.status(404).json({ error: 'Volume not found' });
        return;
      }
      if (volume.status === 'deleted') {
        res.status(400).json({ error: 'Volume already deleted' });
        return;
      }
      await deleteVolumeFinalize(volume);
      await logActivity({
        userId: ctx.user.id,
        organizationId: ctx.server.organization_id,
        eventType: 'volume.deleted',
        entityType: 'volumes',
        entityId: volume.id,
        message: `Volume ${volume.label} deleted from App Platform server ${ctx.server.label}`,
        status: 'success',
        metadata: { vps_id: ctx.server.vps_instance_id, platform_server_id: ctx.server.id },
        suppressNotification: true,
      });
      res.json({ success: true });
    } catch (err) {
      const structured = handleProviderError(err, VOLUME_PROVIDER_TYPE, 'delete volume');
      res.status(structured.statusCode).json({ error: structured.message });
    }
  },
);

export default router;
