import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { requireRdnsBaseDomain } from '../../lib/rdnsHostname.js';
import { requirePublicPanelUrl } from '../../lib/platformInstance.js';
import { resolveAuthorizedKeys } from '../../lib/authorizedKeys.js';
import { validateRootPassword } from '../../lib/rootPasswordPolicy.js';
import { config } from '../../config/index.js';
import { PlatformBillingService, PlatformBillingPaymentError } from '../../services/platformBillingService.js';
import { provisionPlatformServer, reinstallAgent, upsertAppPlatformStackScript } from '../../services/platformProvisionService.js';
import { linodeService } from '../../services/linodeService.js';
import { handleProviderError, sendSafeErrorResponse } from '../../lib/errorHandling.js';
import {
  PlatformCatalogError,
  assertPlatformRegionAllowed,
  listPlatformAllowedRegions,
} from '../../lib/platformCatalog.js';
import {
  HOST_LOG_DOWNLOAD_TAIL,
  HOST_LOG_SOURCES,
  parseHostLogSource,
} from '../../lib/platformHostLogs.js';
import { computePlatformBackupPriceMonthly, PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL } from '../../lib/platformBillingMath.js';
import { enqueuePlatformJob, reconcileStuckInstallingServers } from '../../services/platformJobs.js';
import { getOrgServer, getServerForViewer, PlatformAppError } from '../../services/platformAppService.js';
import { assignPlatformServerIpv6, getPlatformServerIpv6 } from '../../services/platformIpv6Service.js';
import { resolvePlatformServerLabel } from '../../lib/platformLabel.js';
import { attachAgentConnected, toPublicPlatformServer } from '../../lib/platformInstance.js';
import { isAgentConnected } from '../../services/platformAgentBridge.js';
import {
  HOST_LOG_MAX_VIEWERS_PER_SERVER,
  hostLogHubViewerCount,
  subscribeHostLogs,
} from '../../services/platformHostLogHub.js';
import { powerPlatformServer, type PlatformPowerAction } from '../../services/platformPowerService.js';
import { logActivity } from '../../services/activityLogger.js';
import {
  OrderPricingError,
  parseCheckoutAdjustments,
} from '../../services/orderPricingService.js';
import { isSafeDockerImageRef, isSafeDockerImageTarget } from '../../lib/platformDockerImage.js';
import {
  claimReservedIpForCreate,
  releaseReservedIpClaim,
  ReservedIpError,
} from '../../services/reservedIpService.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

router.get('/plans', requirePlatformPermission('platform_view'), async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL}
       WHERE p.is_active = true
       ORDER BY p.display_order ASC, p.price_monthly ASC`,
    );
    res.json({
      plans: result.rows.map((row) => ({
        ...row,
        backup_price_monthly: computePlatformBackupPriceMonthly(row),
      })),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list plans' });
  }
});

router.get('/regions', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const planId = typeof req.query.planId === 'string' ? req.query.planId : '';
    const regions = await listPlatformAllowedRegions({
      planId,
      queryFn: query,
      getLinodeRegions: () => linodeService.getLinodeRegions(),
    });
    res.json({ regions });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list regions' });
  }
});

router.get('/servers', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    await reconcileStuckInstallingServers();
    const result = await query(
      `SELECT s.*, p.name AS plan_name, p.price_monthly, p.min_ram_mb, p.linode_type,
              (SELECT hostname FROM platform_app_domains d
               JOIN platform_apps a ON a.id = d.app_id
               WHERE a.server_id = s.id AND d.is_primary = true
               LIMIT 1) AS primary_hostname
       FROM platform_servers s
       LEFT JOIN platform_plans p ON p.id = s.plan_id
       WHERE s.organization_id = $1 AND s.status <> 'destroyed'
       ORDER BY s.created_at DESC`,
      [organizationId],
    );
    res.json({
      servers: result.rows.map((row) => attachAgentConnected(
        toPublicPlatformServer(row),
        isAgentConnected(String(row.id)),
      )),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list servers' });
  }
});

router.get('/servers/:id', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    await reconcileStuckInstallingServers(req.params.id);
    // Unlike getOrgServer this lookup deliberately returns destroyed servers
    // (owners keep viewing the detail page after destroy), so the admin
    // cross-org viewer rule is applied inline instead of via the helper.
    const detailSql = `
      SELECT s.*, p.name AS plan_name, p.price_monthly, p.min_ram_mb, p.linode_type, p.specifications
      FROM platform_servers s
      LEFT JOIN platform_plans p ON p.id = s.plan_id`;
    const result =
      user.role === 'admin'
        ? await query(`${detailSql} WHERE s.id = $1`, [req.params.id])
        : await query(`${detailSql} WHERE s.id = $1 AND s.organization_id = $2`, [
            req.params.id,
            user.organizationId!,
          ]);
    if (!result.rows.length) return res.status(404).json({ error: 'Server not found' });
    res.json({
      server: attachAgentConnected(
        toPublicPlatformServer(result.rows[0]),
        isAgentConnected(String(result.rows[0].id)),
      ),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load server' });
  }
});

router.post('/servers', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  // Held across the whole handler so every failure path can release the claim.
  let claimedReservedIp: { id: string; address: string; region: string } | null = null;
  try {
    await requireRdnsBaseDomain();
    requirePublicPanelUrl(config.CLIENT_URL);
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const planId = String(req.body?.planId || '');
    const region = String(req.body?.region || '');
    const backupsEnabled = req.body?.backupsEnabled === true;
    const reservedIpIdRaw = req.body?.reservedIpId;
    const reservedIpId =
      typeof reservedIpIdRaw === 'string' && reservedIpIdRaw.trim()
        ? reservedIpIdRaw.trim()
        : null;
    const rootPassword = typeof req.body?.rootPassword === 'string' ? req.body.rootPassword : '';
    const sshKeysRaw = req.body?.sshKeys;
    if (req.body?.deployType && req.body.deployType !== 'docker') {
      return res.status(400).json({ error: 'App Platform servers are Docker only' });
    }
    if (!planId || !region) {
      return res.status(400).json({ error: 'planId and region are required' });
    }
    // Strength-check before the reserved-IP claim and the wallet debit so a
    // bad password can never end in a charge-then-fail.
    const passwordError = validateRootPassword(rootPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError, code: 'ROOT_PASSWORD_INVALID' });
    }
    const customerAuthorizedKeys = await resolveAuthorizedKeys({
      organizationId,
      sshKeys: sshKeysRaw,
    });
    const existingLabels = (await query(
      `SELECT label FROM platform_servers WHERE organization_id = $1 AND status <> 'destroyed'`,
      [organizationId],
    )).rows.map((row) => String(row.label || ''));
    const label = resolvePlatformServerLabel(req.body?.label, existingLabels);
    await assertPlatformRegionAllowed({ region, planId, queryFn: query });

    // Claim before charging the wallet: a stale or already-bound IP must be a
    // 4xx, never a charge-then-fail. Released again on every failure path.
    if (reservedIpId) {
      claimedReservedIp = await claimReservedIpForCreate({
        organizationId,
        reservedIpId,
        region,
      });
    }

    await upsertAppPlatformStackScript();
    const checkoutAdjustments = parseCheckoutAdjustments(req.body);
    const purchased = await PlatformBillingService.purchaseServer({
      organizationId,
      userId: user.id,
      planId,
      region,
      deployType: 'docker',
      label,
      backupsEnabled,
      couponCode: checkoutAdjustments.couponCode,
      taxCountry: checkoutAdjustments.taxCountry,
      taxRegion: checkoutAdjustments.taxRegion,
    });
    const reservedIpForProvision = claimedReservedIp;
    void provisionPlatformServer({
      serverId: purchased.server.id,
      organizationId,
      userId: user.id,
      plan: purchased.plan,
      region,
      deployType: 'docker',
      label,
      backupsEnabled,
      rootPassword,
      customerAuthorizedKeys,
      reservedIp: reservedIpForProvision ?? undefined,
    }).catch(async (err) => {
      console.error('App Platform provision failed:', err);
      const reason = (err as Error).message;
      if (reservedIpForProvision) {
        await releaseReservedIpClaim(reservedIpForProvision.id).catch((releaseErr) => {
          console.error('Failed to release reserved IP claim after provision failure', releaseErr);
        });
      }
      const refunded = await PlatformBillingService.creditUnfulfilledPurchase({
        serverId: purchased.server.id,
        organizationId,
        reason,
        actorUserId: user.id,
      });
      if (!refunded.credited) {
        await query(
          `UPDATE platform_servers SET status = 'degraded', agent_error = $2, updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
          [purchased.server.id, reason],
        );
      }
    });
    res.status(202).json({
      server: attachAgentConnected(
        toPublicPlatformServer(purchased.server),
        isAgentConnected(String(purchased.server?.id || '')),
      ),
    });
  } catch (error) {
    // The claim only survives a successful handover to provisioning. (Null when
    // claimReservedIpForCreate itself threw — it releases its own hold.)
    if (claimedReservedIp) {
      await releaseReservedIpClaim(claimedReservedIp.id).catch((releaseErr) => {
        console.error('Failed to release reserved IP claim after create failure', releaseErr);
      });
    }
    if (error instanceof ReservedIpError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof PlatformCatalogError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    if (error instanceof PlatformBillingPaymentError) {
      return res.status(402).json({ error: error.message });
    }
    if (error instanceof OrderPricingError) {
      return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to create App Platform server' });
  }
});

async function handlePower(req: Request, res: Response, action: PlatformPowerAction) {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getOrgServer(req.params.id, user.organizationId!);
    const result = await powerPlatformServer({
      server,
      action,
      actorUserId: user.id,
    });
    const refreshed = await getOrgServer(req.params.id, user.organizationId!);
    res.json({
      ok: true,
      status: result.status,
      server: attachAgentConnected(
        toPublicPlatformServer(refreshed),
        isAgentConnected(String(refreshed.id)),
      ),
    });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    const structured = handleProviderError(error, 'linode', `${action} App Platform server`);
    res.status(structured.statusCode).json({ error: structured.message });
  }
}

router.post('/servers/:id/boot', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  await handlePower(req, res, 'boot');
});

router.post('/servers/:id/shutdown', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  await handlePower(req, res, 'shutdown');
});

router.post('/servers/:id/reboot', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  await handlePower(req, res, 'reboot');
});

router.post('/servers/:id/cancel', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const result = await PlatformBillingService.cancelAtPeriodEnd(req.params.id, user.organizationId!, user.id);
    res.json({
      server: attachAgentConnected(
        toPublicPlatformServer(result),
        isAgentConnected(String(result?.id || req.params.id)),
      ),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to cancel server' });
  }
});

router.post('/servers/:id/resize', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const targetPlanId = String(req.body?.planId || '').trim();
    const migrationType = req.body?.migrationType === 'cold' ? 'cold' : 'warm';
    const allowAutoDiskResize = req.body?.allowAutoDiskResize !== false;
    if (!targetPlanId) {
      return res.status(400).json({ error: 'planId is required' });
    }

    const server = await getOrgServer(req.params.id, organizationId);
    if (!server.provider_instance_id) {
      return res.status(409).json({ error: 'Server is still provisioning and cannot change plan yet' });
    }
    if (!['ready', 'degraded', 'stopped'].includes(server.status)) {
      return res.status(409).json({ error: `Server is ${server.status} — wait for it to settle before changing its plan` });
    }
    if (String(server.pending_plan_id || '') === targetPlanId) {
      return res.status(400).json({ error: 'That plan change is already scheduled' });
    }

    // No-op guard against the LIVE Linode type (not the row's plan_id), so a
    // half-applied resize can't be re-sent as a "change".
    let liveType: string | null = null;
    try {
      const live = await linodeService.getLinodeInstance(Number(server.provider_instance_id));
      liveType = typeof live.type === 'string' ? live.type : null;
    } catch (err) {
      const structured = handleProviderError(err, 'linode', 'read App Platform server before resize');
      return res.status(structured.statusCode).json({ error: structured.message });
    }

    const plans = await query(
      `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL}
       WHERE p.id IN ($1, $2)`,
      [String(server.plan_id), targetPlanId],
    );
    const currentPlan = plans.rows.find((row) => String(row.id) === String(server.plan_id));
    const targetPlan = plans.rows.find((row) => String(row.id) === targetPlanId && row.is_active === true);
    if (!currentPlan) return res.status(409).json({ error: 'Current plan missing — contact support' });
    if (!targetPlan) return res.status(400).json({ error: 'Target plan not found or inactive' });
    if (String(targetPlan.id) === String(currentPlan.id) || targetPlan.linode_type === liveType) {
      return res.status(400).json({ error: 'This server is already on that plan' });
    }

    const isUpgrade = Number(targetPlan.price_monthly) >= Number(currentPlan.price_monthly);
    if (!isUpgrade) {
      const scheduled = await PlatformBillingService.schedulePlanDowngrade({
        serverId: server.id,
        organizationId,
        targetPlanId: targetPlan.id,
        actorUserId: user.id,
      });
      return res.json({
        ok: true,
        applied: 'at_renewal',
        server: attachAgentConnected(
          toPublicPlatformServer(scheduled.server),
          isAgentConnected(String(server.id)),
        ),
      });
    }

    // Upgrade: debit the prorated delta first (no charge when Linode rejects),
    // then resize; a rejected resize refunds via revertFailedPlanResize.
    let upgrade: Awaited<ReturnType<typeof PlatformBillingService.applyPlanUpgradeNow>>;
    try {
      upgrade = await PlatformBillingService.applyPlanUpgradeNow({
        serverId: server.id,
        organizationId,
        targetPlanId: targetPlan.id,
        actorUserId: user.id,
      });
    } catch (err) {
      if (err instanceof PlatformBillingPaymentError) {
        return res.status(402).json({ error: err.message });
      }
      throw err;
    }
    if (upgrade.linodeType !== liveType) {
      try {
        await linodeService.resizeLinodeInstance(Number(upgrade.providerInstanceId), upgrade.linodeType, {
          allow_auto_disk_resize: allowAutoDiskResize,
          migration_type: migrationType,
        });
      } catch (err) {
        const structured = handleProviderError(err, 'linode', 'resize App Platform server');
        await PlatformBillingService.revertFailedPlanResize({
          serverId: server.id,
          organizationId,
          targetPlanId: upgrade.toPlan.id,
          previousPlanId: upgrade.fromPlan.id,
          previousStatus: upgrade.previousStatus,
          previousHiddenPlanId: upgrade.previousHiddenPlanId,
          refund: upgrade.charge,
          cycleId: upgrade.cycleId,
          reason: structured.message,
          actorUserId: user.id,
        }).catch((revertErr) => {
          console.error('App Platform resize revert failed:', revertErr);
        });
        return res.status(structured.statusCode).json({ error: structured.message });
      }
    }

    const refreshed = await getOrgServer(req.params.id, organizationId);
    res.json({
      ok: true,
      applied: 'now',
      charge: upgrade.charge,
      server: attachAgentConnected(
        toPublicPlatformServer(refreshed),
        isAgentConnected(String(server.id)),
      ),
    });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    if (error instanceof PlatformBillingPaymentError) {
      return res.status(402).json({ error: error.message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to change plan' });
  }
});

router.get('/servers/:id/ssh-target', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    if (!server.vps_instance_id) {
      return res.status(409).json({ error: 'SSH is available after the server exists' });
    }
    res.json({ instanceId: server.vps_instance_id });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to resolve SSH target' });
  }
});

router.post('/servers/:id/reinstall-agent', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const result = await reinstallAgent(req.params.id, user.organizationId!);
    res.json({ ok: true, enrollIssued: Boolean(result.enrollToken), via: result.via });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to reinstall agent' });
  }
});

router.get('/servers/:id/ipv6', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    // Resolve authorization first, then scope by the server's own org so
    // cross-org admin viewers read the owning org's data, never their own.
    const server = await getServerForViewer(req.params.id, user);
    const result = await getPlatformServerIpv6({ serverId: server.id, organizationId: server.organization_id });
    res.json(result);
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load IPv6' });
  }
});

router.post('/servers/:id/ipv6/assign', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const result = await assignPlatformServerIpv6({
      serverId: req.params.id,
      organizationId: user.organizationId!,
      userId: user.id,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to assign IPv6' });
  }
});

router.post('/servers/:id/health-check', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'health', payload: {} });
    res.json({ ok: true, jobId: job.id });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue health check' });
  }
});

router.post('/servers/:id/prune', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'server.prune', payload: {} });
    res.json({ ok: true, jobId: job.id });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue prune' });
  }
});

router.get('/servers/:id/images', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    if (!isAgentConnected(server.id)) {
      return res.status(503).json({ error: 'Agent is offline' });
    }
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'server.images.list', payload: {} });
    res.json({ jobId: job.id });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue image list' });
  }
});

router.post('/servers/:id/images/pull', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const image = (req.body as { image?: unknown } | undefined)?.image;
    if (!isSafeDockerImageRef(image)) {
      return res.status(400).json({ error: 'Invalid image reference' });
    }
    const server = await getOrgServer(req.params.id, organizationId);
    if (!isAgentConnected(server.id)) {
      return res.status(503).json({ error: 'Agent is offline' });
    }
    const job = await enqueuePlatformJob({
      serverId: server.id,
      action: 'server.images.pull',
      payload: { image },
    });
    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.images_pull',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Queued Docker image pull ${image} on App Platform server ${server.label}`,
      status: 'success',
      metadata: { jobId: job.id, image },
    }).catch((logErr) => console.warn('Failed to log platform.server.images_pull:', logErr));
    res.json({ jobId: job.id });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue image pull' });
  }
});

router.delete('/servers/:id/images', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const organizationId = user.organizationId!;
    const body = (req.body || {}) as { id?: unknown; image?: unknown };
    const target = body.id ?? body.image;
    if (!isSafeDockerImageTarget(target)) {
      return res.status(400).json({ error: 'Invalid image id or reference' });
    }
    const server = await getOrgServer(req.params.id, organizationId);
    if (!isAgentConnected(server.id)) {
      return res.status(503).json({ error: 'Agent is offline' });
    }
    const job = await enqueuePlatformJob({
      serverId: server.id,
      action: 'server.images.remove',
      payload: { id: target },
    });
    await logActivity({
      userId: user.id,
      organizationId,
      eventType: 'platform.server.images_remove',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Queued Docker image remove ${target} on App Platform server ${server.label}`,
      status: 'success',
      metadata: { jobId: job.id, target },
    }).catch((logErr) => console.warn('Failed to log platform.server.images_remove:', logErr));
    res.json({ jobId: job.id });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue image remove' });
  }
});

router.post('/servers/:id/update', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'server.update', payload: {} });
    res.json({ ok: true, jobId: job.id });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue OS update' });
  }
});

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Live host logs over SSE (agent, Caddy, Docker, first-boot). The response is
 * a viewer on the panel-side host-log hub: ONE agent session per server fans
 * out to every viewer, source/tail selection happens client-side, and rapid
 * tab switching never touches the connection, the agent session, or
 * journalctl. Old `source`/`tail` query params are accepted and ignored.
 * Per-app compose logs live on GET /apps/:id/logs/stream.
 */
router.get('/servers/:id/logs/stream', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    if (!isAgentConnected(server.id)) {
      return res.status(503).json({ error: 'Agent is offline' });
    }
    if (hostLogHubViewerCount(server.id) >= HOST_LOG_MAX_VIEWERS_PER_SERVER) {
      return res.status(429).json({ error: 'Too many concurrent log viewers for this server. Close other log tabs and retry.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      await subscribeHostLogs(server.id, req, res);
    } catch {
      // The agent dropped between the isAgentConnected check and the session
      // start — end the response instead of hanging on heartbeats forever.
      if (!res.writableEnded && !res.destroyed) {
        res.write(`event: logerror\ndata: ${JSON.stringify({ message: 'Agent is offline' })}\n\n`);
        res.write(`event: end\ndata: ${JSON.stringify({ error: 'Agent is offline' })}\n\n`);
        res.end();
      }
    }
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to stream host logs' });
  }
});

/**
 * Full host-log download (one-shot, non-following). The live stream tails at
 * most 1000 lines; this fetches the last HOST_LOG_DOWNLOAD_TAIL lines per
 * source via the agent's server.logs.get job and returns them as a plain
 * text attachment. `source=all` concatenates every source with headers.
 */
router.get('/servers/:id/logs/download', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    const source = parseHostLogSource(req.query.source);
    if (!source) {
      return res.status(400).json({ error: 'source must be all, agent, caddy, docker, or firstboot' });
    }
    if (!isAgentConnected(server.id)) {
      return res.status(503).json({ error: 'Agent is offline' });
    }
    const sources = source === 'all' ? HOST_LOG_SOURCES : [source];
    const sections: string[] = [];
    for (const src of sources) {
      const queued = await enqueuePlatformJob({
        serverId: server.id,
        action: 'server.logs.get',
        payload: { source: src, tail: HOST_LOG_DOWNLOAD_TAIL },
      });
      const deadline = Date.now() + 15_000;
      let text = '';
      let status = 'queued';
      while (Date.now() < deadline) {
        const row = (await query(
          `SELECT status, log_text, error_message FROM platform_jobs WHERE id = $1`,
          [queued.id],
        )).rows[0];
        if (row && (row.status === 'succeeded' || row.status === 'failed')) {
          status = row.status;
          text = String(row.log_text || row.error_message || '');
          break;
        }
        await sleep(250);
      }
      if (status === 'queued') {
        return res.status(504).json({ error: 'Log fetch timed out — try again' });
      }
      if (status === 'failed') {
        if (/unknown action/i.test(text)) {
          return res.status(501).json({ error: 'Agent is outdated — reinstall the agent in Settings to download full logs' });
        }
        return res.status(502).json({ error: text || 'Agent log fetch failed' });
      }
      sections.push(sources.length > 1 ? `===== ${src} =====\n${text}` : text);
    }
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    res.setHeader('Content-Disposition', `attachment; filename="${source}-${stamp}.log"`);
    res.type('text/plain').send(sections.join('\n\n'));
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to download host logs' });
  }
});

export default router;
