import express from 'express';
import type { Request, Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { linodeService } from '../../services/linodeService.js';
import { handleProviderError, sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import {
  PlatformBillingService,
  PlatformBillingPaymentError,
} from '../../services/platformBillingService.js';
import { getOrgServer, getServerForViewer, PlatformAppError } from '../../services/platformAppService.js';
import { computePlatformBackupPriceMonthly, PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL } from '../../lib/platformBillingMath.js';
import { BACKUP_DAY_OPTIONS, BACKUP_WINDOW_OPTIONS } from '../vps/shared/utils.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

const RESIZABLE_STATUSES = ['ready', 'degraded', 'stopped'];

async function loadBackupPriceMonthly(server: any): Promise<number> {
  const result = await query(
    `SELECT priced.price_monthly, priced.vps_backup_price_monthly, priced.vps_backup_upcharge_monthly
     FROM platform_servers s
     JOIN (${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL}) priced ON priced.id = s.plan_id
     WHERE s.id = $1`,
    [String(server.id)],
  );
  const row = result.rows[0];
  return row ? computePlatformBackupPriceMonthly(row) : 0;
}

function requireProviderInstanceId(server: any, res: Response): number | null {
  const providerInstanceId = Number(server.provider_instance_id);
  if (!Number.isFinite(providerInstanceId) || providerInstanceId <= 0) {
    res.status(409).json({ error: 'Backups are available once the server exists' });
    return null;
  }
  return providerInstanceId;
}

router.get('/servers/:id/backups', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    const providerInstanceId = requireProviderInstanceId(server, res);
    if (providerInstanceId === null) return;

    const [backups, detail, backupPriceMonthly] = await Promise.all([
      linodeService.getLinodeInstanceBackups(providerInstanceId),
      linodeService.getLinodeInstance(providerInstanceId).catch(() => null),
      loadBackupPriceMonthly(server),
    ]);
    const service = (detail as { backups?: Record<string, any> } | null)?.backups ?? null;
    res.json({
      enabled: service?.enabled === true || server.backups_enabled === true,
      backupPriceMonthly,
      schedule: service?.schedule
        ? { day: service.schedule.day ?? null, window: service.schedule.window ?? null }
        : null,
      lastSuccessful: service?.last_successful ?? null,
      automatic: Array.isArray(backups.automatic) ? backups.automatic : [],
      snapshot: backups.snapshot?.current ?? null,
      snapshotInProgress: backups.snapshot?.in_progress ?? null,
    });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    const structured = handleProviderError(error, 'linode', 'list App Platform backups');
    if (structured.statusCode !== 500) return res.status(structured.statusCode).json({ error: structured.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load backups' });
  }
});

router.post('/servers/:id/backups/enable', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const providerInstanceId = requireProviderInstanceId(server, res);
    if (providerInstanceId === null) return;
    if (!RESIZABLE_STATUSES.includes(server.status)) {
      return res.status(409).json({ error: `Server is ${server.status} — wait for it to settle before enabling backups` });
    }
    if (server.backups_enabled === true) {
      return res.status(400).json({ error: 'Backups are already enabled for this server' });
    }

    const backupPriceMonthly = await loadBackupPriceMonthly(server);
    // Debit the prorated remainder of the current period first; if Linode then
    // rejects the enable (e.g. the 24h re-enable cooldown), refund it.
    const charge = await PlatformBillingService.chargeProratedAddOn({
      serverId: server.id,
      organizationId,
      monthlyPrice: backupPriceMonthly,
      description: `App Platform backups enable: ${server.label}`,
      kind: 'backups_enable',
      actorUserId: user.id,
    });

    try {
      await linodeService.enableLinodeBackups(providerInstanceId);
    } catch (err) {
      if (charge.cycleId) {
        await PlatformBillingService.refundAdjustmentCycle({
          cycleId: charge.cycleId,
          organizationId,
          reason: 'Backup enable was rejected',
        }).catch((refundErr) => console.error('App Platform backup enable refund failed:', refundErr));
      }
      const structured = handleProviderError(err, 'linode', 'enable App Platform backups');
      return res.status(structured.statusCode).json({ error: structured.message });
    }

    // Guard the flip with backups_enabled = false: a concurrent enable that
    // won the race already flipped this row, so a second request must refund
    // its own charge rather than silently double-bill the wallet.
    const updated = await query(
      `UPDATE platform_servers SET backups_enabled = true, updated_at = now()
       WHERE id = $1 AND organization_id = $2 AND backups_enabled = false
       RETURNING backups_enabled`,
      [server.id, organizationId],
    );

    if (!updated.rows.length) {
      if (charge.cycleId) {
        await PlatformBillingService.refundAdjustmentCycle({
          cycleId: charge.cycleId,
          organizationId,
          reason: 'Backups were already enabled by a concurrent request',
        }).catch((refundErr) => console.error('App Platform backup enable refund failed (race):', refundErr));
      }
      return res.status(400).json({ error: 'Backups are already enabled for this server' });
    }

    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.backups_enable',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Enabled backups for App Platform server ${server.label}`,
      status: 'success',
      metadata: { charge: charge.amount, monthlyPrice: backupPriceMonthly },
    }).catch((logErr) => console.warn('Failed to log platform.server.backups_enable:', logErr));

    res.json({
      ok: true,
      enabled: updated.rows[0]?.backups_enabled === true,
      charged: charge.amount,
      backupPriceMonthly,
    });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    if (error instanceof PlatformBillingPaymentError) {
      return res.status(402).json({ error: error.message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to enable backups' });
  }
});

router.post('/servers/:id/backups/disable', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const providerInstanceId = requireProviderInstanceId(server, res);
    if (providerInstanceId === null) return;
    if (server.backups_enabled !== true) {
      return res.status(400).json({ error: 'Backups are not enabled for this server' });
    }

    await linodeService.cancelLinodeBackups(providerInstanceId);

    await query(
      `UPDATE platform_servers SET backups_enabled = false, updated_at = now()
       WHERE id = $1 AND organization_id = $2`,
      [server.id, organizationId],
    );

    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.backups_disable',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Disabled backups for App Platform server ${server.label} (no refund; next renewal bills plan only)`,
      status: 'info',
    }).catch((logErr) => console.warn('Failed to log platform.server.backups_disable:', logErr));

    res.json({ ok: true, enabled: false });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    const structured = handleProviderError(error, 'linode', 'disable App Platform backups');
    if (structured.statusCode !== 500) return res.status(structured.statusCode).json({ error: structured.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to disable backups' });
  }
});

router.post('/servers/:id/backups/schedule', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const providerInstanceId = requireProviderInstanceId(server, res);
    if (providerInstanceId === null) return;

    const day = String(req.body?.day || '').trim();
    const window = String(req.body?.window || '').trim();
    if (!BACKUP_DAY_OPTIONS.has(day)) {
      return res.status(400).json({ error: 'day must be a weekday name (Sunday–Saturday)' });
    }
    if (!BACKUP_WINDOW_OPTIONS.has(window)) {
      return res.status(400).json({ error: 'window must be a two-hour slot (W0–W22)' });
    }

    await linodeService.updateLinodeBackupSchedule(providerInstanceId, { day, window });

    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.backups_schedule',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Backup schedule for App Platform server ${server.label} set to ${day} ${window}`,
      status: 'success',
      metadata: { day, window },
    }).catch((logErr) => console.warn('Failed to log platform.server.backups_schedule:', logErr));

    res.json({ ok: true, day, window });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    const structured = handleProviderError(error, 'linode', 'update App Platform backup schedule');
    if (structured.statusCode !== 500) return res.status(structured.statusCode).json({ error: structured.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to save backup schedule' });
  }
});

router.post('/servers/:id/backups/snapshot', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const providerInstanceId = requireProviderInstanceId(server, res);
    if (providerInstanceId === null) return;
    if (server.backups_enabled !== true) {
      return res.status(409).json({ error: 'Enable backups before taking snapshots' });
    }

    const rawLabel = String(req.body?.label || '').trim();
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13);
    const fallback = `${String(server.label || 'server').slice(0, 200)}-manual-${stamp}`;
    const label = (rawLabel || fallback).slice(0, 255);
    const snapshot = await linodeService.createLinodeBackup(providerInstanceId, label);

    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.backups_snapshot',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Manual snapshot started for App Platform server ${server.label}`,
      status: 'success',
      metadata: { label },
    }).catch((logErr) => console.warn('Failed to log platform.server.backups_snapshot:', logErr));

    res.json({ ok: true, snapshot });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    const structured = handleProviderError(error, 'linode', 'snapshot App Platform server');
    if (structured.statusCode !== 500) return res.status(structured.statusCode).json({ error: structured.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to start snapshot' });
  }
});

router.post('/servers/:id/backups/:backupId/restore', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const providerInstanceId = requireProviderInstanceId(server, res);
    if (providerInstanceId === null) return;

    const backupId = Number(req.params.backupId);
    if (!Number.isFinite(backupId) || backupId <= 0) {
      return res.status(400).json({ error: 'Invalid backup id' });
    }
    const overwrite = req.body?.overwrite !== false;

    await linodeService.restoreLinodeBackup(providerInstanceId, backupId, {
      overwrite,
      targetInstanceId: providerInstanceId,
    });

    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.backups_restore',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Backup restore started for App Platform server ${server.label} — disks will be overwritten`,
      status: 'warning',
      metadata: { backupId, overwrite },
    }).catch((logErr) => console.warn('Failed to log platform.server.backups_restore:', logErr));

    res.json({ ok: true, backupId, overwrite });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    const structured = handleProviderError(error, 'linode', 'restore App Platform backup');
    if (structured.statusCode !== 500) return res.status(structured.statusCode).json({ error: structured.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to restore backup' });
  }
});

export default router;
