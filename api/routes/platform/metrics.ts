import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { enqueuePlatformJob } from '../../services/platformJobs.js';
import { getOrgServer, getServerForViewer, PlatformAppError } from '../../services/platformAppService.js';
import { linodeService } from '../../services/linodeService.js';
import type {
  LinodeInstanceStatsResponse,
  LinodeInstanceStatsSeries,
} from '../../services/linodeService.js';
import { toProviderInstanceId } from '../../services/volumeHelpers.js';
import {
  type MetricSeriesPayload,
  deriveTimeframe,
  normalizeSeries,
  summarizeSeries,
} from '../vps/shared/types.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

/** Latest metrics snapshot from the last heartbeat — no polling of the agent required. */
router.get('/servers/:id/metrics', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    res.json({ metrics: server.metrics || {}, agentVersion: server.agent_version, lastHeartbeatAt: server.last_heartbeat_at });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load metrics' });
  }
});

/**
 * Queue an on-demand refresh (per-container stats included) instead of waiting for the next heartbeat.
 */
router.post('/servers/:id/metrics/refresh', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const server = await getOrgServer(req.params.id, organizationId);
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'server.stats', payload: {} });
    res.json({ ok: true, jobId: job.id });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue metrics refresh' });
  }
});

/**
 * 24h host-level time series (CPU / network / IO / swap) from the provider —
 * the same Linode stats call the VPS detail page uses, since an App Platform
 * server is a dedicated Linode. Returns `{ metrics: null }` when the server
 * has no provider instance yet (still provisioning or non-Linode).
 */
router.get('/servers/:id/metrics/history', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    const providerId = toProviderInstanceId(server.provider_instance_id);
    if (!providerId) {
      return res.json({ metrics: null });
    }

    try {
      const stats: LinodeInstanceStatsResponse = await linodeService.getLinodeInstanceStats(providerId);
      const statsPayload = stats?.data && typeof stats.data === 'object' ? stats.data : stats;
      const metricsSource: LinodeInstanceStatsSeries =
        statsPayload && typeof statsPayload === 'object' ? (statsPayload as LinodeInstanceStatsSeries) : {};

      const cpuSeries = normalizeSeries(metricsSource?.cpu);
      const ipv4InSeries = normalizeSeries(metricsSource?.netv4?.in);
      const ipv4OutSeries = normalizeSeries(metricsSource?.netv4?.out);
      const ioSeries = normalizeSeries(metricsSource?.io?.io);
      const swapSeries = normalizeSeries(metricsSource?.io?.swap);

      const metrics: {
        timeframe: { start: number | null; end: number | null };
        cpu?: MetricSeriesPayload;
        network?: { inbound?: MetricSeriesPayload; outbound?: MetricSeriesPayload };
        io?: { read?: MetricSeriesPayload; swap?: MetricSeriesPayload };
      } = {
        timeframe: deriveTimeframe([cpuSeries, ipv4InSeries, ipv4OutSeries, ioSeries, swapSeries]),
        cpu: { series: cpuSeries, summary: summarizeSeries(cpuSeries), unit: 'percent' },
        network: {
          inbound: { series: ipv4InSeries, summary: summarizeSeries(ipv4InSeries), unit: 'bitsPerSecond' },
          outbound: { series: ipv4OutSeries, summary: summarizeSeries(ipv4OutSeries), unit: 'bitsPerSecond' },
        },
        io: {
          read: { series: ioSeries, summary: summarizeSeries(ioSeries), unit: 'blocksPerSecond' },
          swap: { series: swapSeries, summary: summarizeSeries(swapSeries), unit: 'blocksPerSecond' },
        },
      };
      res.json({ metrics });
    } catch (providerError) {
      // Provider stats can 404 right after provision or while the host is
      // offline — surface as "no data" instead of a hard failure so the tab
      // still renders the snapshot cards.
      console.warn('Failed to fetch platform server metric history:', providerError);
      res.json({ metrics: null });
    }
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load metrics history' });
  }
});

router.get('/jobs/:id/result', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const result = await query(
      `SELECT j.status, j.log_text, j.error_message, s.organization_id
       FROM platform_jobs j
       JOIN platform_servers s ON s.id = j.server_id
       WHERE j.id = $1`,
      [req.params.id],
    );
    const job = result.rows[0];
    // Fetch-then-authorize: admins may view any org's job result; everyone
    // else only their own organization's. Both fail as the same 404.
    if (!job || (user.role !== 'admin' && job.organization_id !== user.organizationId)) {
      return res.status(404).json({ error: 'Job not found' });
    }
    const row = job;
    let parsed: unknown = null;
    if (row.status === 'succeeded' && row.log_text) {
      try { parsed = JSON.parse(row.log_text); } catch { parsed = row.log_text; }
    }
    res.json({ status: row.status, data: parsed, error: row.error_message });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load job result' });
  }
});

export default router;
