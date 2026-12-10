import express, { type Request, type Response } from 'express';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { LinodeToggleService } from '../../services/linodeToggle.js';
import { linodeService } from '../../services/linodeService.js';
import { logActivity } from '../../services/activityLogger.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';

const router = express.Router();

router.use(authenticateToken, requireAdmin);

/** Shared page/pageSize parsing for the Linode account-billing/monitoring read-through routes below. */
function parsePagination(q: Request['query']): { page: number; pageSize: number } {
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(500, Math.max(1, Number(q.pageSize ?? q.page_size) || 25));
  return { page, pageSize };
}

/**
 * GET /api/admin/linode/status
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const status = await LinodeToggleService.getStatus();
    res.json(status);
  } catch (error: any) {
    console.error('Failed to get linode integration status:', error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to get linode status' });
  }
});

/**
 * PATCH /api/admin/linode/status
 */
router.patch('/status', async (req: Request, res: Response) => {
  const { enabled } = req.body;
  const userId = (req as any).user?.id;

  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be a boolean' });
  }

  try {
    if (!enabled) {
      const activeResult = await query(
        `SELECT COUNT(*)::int AS n
         FROM vps_instances
         WHERE status NOT IN ('deleted', 'terminated')`,
      );
      const activeCount = activeResult.rows[0]?.n ?? 0;

      if (activeCount > 0) {
        // Whitelabel: resolve the admin-set provider name (same source as every
        // other VPS activity message), falling back to "Cloud Provider".
        const providerRow = await query(
          `SELECT name FROM service_providers WHERE type = 'linode' LIMIT 1`,
        );
        const providerName = providerRow.rows[0]?.name || 'Cloud Provider';

        await logActivity({
          userId,
          eventType: 'vps.toggle.disable_attempt_blocked',
          entityType: 'platform_integration',
          entityId: 'linode',
          message: `Attempted to disable ${providerName}/VPS while ${activeCount} instance(s) still active`,
          status: 'error',
          metadata: { activeCount },
        });

        return res.status(409).json({
          error: `Cannot disable VPS hosting while ${activeCount} instance(s) are not deleted or terminated.`,
          activeCount,
        });
      }
    }

    await LinodeToggleService.setRuntimeEnabled(enabled, userId);
    const status = await LinodeToggleService.getStatus();
    res.json(status);
  } catch (error: any) {
    console.error('Failed to update linode status:', error);
    sendSafeErrorResponse(res, error, 400, { fallbackMessage: 'Failed to update linode status' });
  }
});

// ---------------------------------------------------------------------------
// Account billing — invoices, invoice items, payments, payment methods
// Read-only: lets admins verify actual Linode base cost against the
// customer-facing rate (base cost + admin markup), something the platform
// has zero visibility into today (local wallet/transaction data only).
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/linode/account/invoices
 */
router.get('/account/invoices', async (req: Request, res: Response) => {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const result = await linodeService.getAccountInvoices({ page, pageSize });
    res.json(result);
  } catch (error: any) {
    console.error('Failed to fetch Linode account invoices:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch account invoices' });
  }
});

/**
 * GET /api/admin/linode/account/invoices/:invoiceId
 */
router.get('/account/invoices/:invoiceId', async (req: Request, res: Response) => {
  const invoiceId = Number(req.params.invoiceId);
  if (!Number.isFinite(invoiceId)) {
    return res.status(400).json({ error: 'invoiceId must be a number' });
  }
  try {
    const invoice = await linodeService.getAccountInvoice(invoiceId);
    res.json(invoice);
  } catch (error: any) {
    console.error('Failed to fetch Linode invoice:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch invoice' });
  }
});

/**
 * GET /api/admin/linode/account/invoices/:invoiceId/items
 */
router.get('/account/invoices/:invoiceId/items', async (req: Request, res: Response) => {
  const invoiceId = Number(req.params.invoiceId);
  if (!Number.isFinite(invoiceId)) {
    return res.status(400).json({ error: 'invoiceId must be a number' });
  }
  try {
    const { page, pageSize } = parsePagination(req.query);
    const result = await linodeService.getAccountInvoiceItems(invoiceId, { page, pageSize });
    res.json(result);
  } catch (error: any) {
    console.error('Failed to fetch Linode invoice items:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch invoice items' });
  }
});

/**
 * GET /api/admin/linode/account/payments
 */
router.get('/account/payments', async (req: Request, res: Response) => {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const result = await linodeService.getAccountPayments({ page, pageSize });
    res.json(result);
  } catch (error: any) {
    console.error('Failed to fetch Linode account payments:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch account payments' });
  }
});

// ---------------------------------------------------------------------------
// Account maintenance windows — scheduled host migrations/maintenance
// affecting customer VPS uptime. Cross-referenced against
// vps_instances.provider_instance_id so admins can see which of their own
// customer instances are affected (flat annotation, not a correlation
// dashboard).
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/linode/account/maintenance
 */
router.get('/account/maintenance', async (req: Request, res: Response) => {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const result = await linodeService.getAccountMaintenance({ page, pageSize });

    const linodeEntityIds = Array.from(
      new Set(
        result.data
          .filter((m) => (m.entity?.type || '').toLowerCase() === 'linode' && m.entity?.id != null)
          .map((m) => String(m.entity.id)),
      ),
    );

    const instanceByProviderId = new Map<string, { id: string; label: string; organization_id: string; organization_name: string | null }>();
    if (linodeEntityIds.length > 0) {
      const rows = await query(
        `SELECT v.id, v.label, v.organization_id, v.provider_instance_id, org.name AS organization_name
         FROM vps_instances v
         LEFT JOIN organizations org ON org.id = v.organization_id
         WHERE v.provider_instance_id = ANY($1::text[])`,
        [linodeEntityIds],
      );
      for (const row of rows.rows) {
        instanceByProviderId.set(String(row.provider_instance_id), row);
      }
    }

    const data = result.data.map((m) => {
      const isLinodeEntity = (m.entity?.type || '').toLowerCase() === 'linode';
      const match = isLinodeEntity ? instanceByProviderId.get(String(m.entity?.id)) : undefined;
      return {
        ...m,
        skypanel_instance: match
          ? {
              id: match.id,
              label: match.label,
              organization_id: match.organization_id,
              organization_name: match.organization_name,
            }
          : null,
      };
    });

    res.json({ ...result, data });
  } catch (error: any) {
    console.error('Failed to fetch Linode account maintenance:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch account maintenance' });
  }
});

// ---------------------------------------------------------------------------
// Account users / OAuth clients — read-only visibility into which staff/API
// keys can touch the shared reseller Linode account. Write access to
// grants/permissions is explicitly out of scope for v1.
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/linode/account/users
 */
router.get('/account/users', async (req: Request, res: Response) => {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const result = await linodeService.getAccountUsers({ page, pageSize });
    res.json(result);
  } catch (error: any) {
    console.error('Failed to fetch Linode account users:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch account users' });
  }
});

/**
 * GET /api/admin/linode/account/users/:username/grants
 */
router.get('/account/users/:username/grants', async (req: Request, res: Response) => {
  try {
    const grants = await linodeService.getAccountUserGrants(req.params.username);
    res.json(grants);
  } catch (error: any) {
    console.error('Failed to fetch Linode user grants:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch user grants' });
  }
});

/**
 * GET /api/admin/linode/account/oauth-clients
 */
router.get('/account/oauth-clients', async (req: Request, res: Response) => {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const result = await linodeService.getOAuthClients({ page, pageSize });
    // Never forward the client secret to the browser (only returned once by
    // Linode at creation time anyway — the list endpoint sends it redacted,
    // but strip defensively).
    res.json({ ...result, data: result.data.map(({ secret: _secret, ...rest }) => rest) });
  } catch (error: any) {
    console.error('Failed to fetch Linode OAuth clients:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch OAuth clients' });
  }
});

// ---------------------------------------------------------------------------
// Capacity signals — aggregate region/plan-type availability constraints
// into a simple planning view.
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/linode/capacity
 */
router.get('/capacity', async (_req: Request, res: Response) => {
  try {
    const [regionPlans, accountAvailability] = await Promise.all([
      linodeService.getRegionsAvailability(),
      linodeService.getAccountAvailability(),
    ]);

    const constrainedPlans = regionPlans.filter((r) => r.available === false);
    const regionsWithGaps = accountAvailability.filter((a) => (a.unavailable?.length ?? 0) > 0);

    res.json({
      constrainedPlans,
      accountAvailability,
      summary: {
        totalRegionPlanCombos: regionPlans.length,
        constrainedCombos: constrainedPlans.length,
        regionsWithServiceGaps: regionsWithGaps.length,
      },
    });
  } catch (error: any) {
    console.error('Failed to fetch Linode capacity signals:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch capacity signals' });
  }
});

// ---------------------------------------------------------------------------
// Monitoring/alerts — stretch item, kept minimal (read-only lists only).
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/linode/monitor/alert-channels
 */
router.get('/monitor/alert-channels', async (_req: Request, res: Response) => {
  try {
    const data = await linodeService.getMonitorAlertChannels();
    res.json({ data });
  } catch (error: any) {
    console.error('Failed to fetch Linode monitor alert channels:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch alert channels' });
  }
});

/**
 * GET /api/admin/linode/monitor/alert-definitions
 */
router.get('/monitor/alert-definitions', async (_req: Request, res: Response) => {
  try {
    const data = await linodeService.getMonitorAlertDefinitions();
    res.json({ data });
  } catch (error: any) {
    console.error('Failed to fetch Linode monitor alert definitions:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch alert definitions' });
  }
});

/**
 * GET /api/admin/linode/monitor/dashboards
 */
router.get('/monitor/dashboards', async (_req: Request, res: Response) => {
  try {
    const data = await linodeService.getMonitorDashboards();
    res.json({ data });
  } catch (error: any) {
    console.error('Failed to fetch Linode monitor dashboards:', error);
    sendSafeErrorResponse(res, error, 502, { fallbackMessage: 'Failed to fetch dashboards' });
  }
});

export default router;
