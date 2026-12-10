import express, { type Request, type Response } from "express";
import { authenticateToken } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { query, transaction } from "../../lib/database.js";
import { EnhanceApiError, EnhanceService } from "../../services/enhanceService.js";
import { logActivity } from "../../services/activityLogger.js";
import { config } from "../../config/index.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  sendHostingCancelledEmail,
  sendHostingTrialConvertedEmail,
} from "../../services/emailService.js";
import {
  enqueueProvisioningJob,
  processProvisioningJobById,
} from "../../services/provisioningQueueService.js";
import { RefundService } from "../../services/refundService.js";
import {
  HostingBillingService,
  HostingBillingPaymentError,
  HostingBillingRequestError,
} from "../../services/hostingBillingService.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { parseCheckoutAdjustments } from "../../services/orderPricingService.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionForOrganization } from "../../lib/hostingEnhanceOrg.js";
import {
  classifyHostingSubscription,
  presentCustomerHostingService,
} from "../../lib/hostingSubscriptionStatus.js";
import { getDatabaseQuota, type DatabaseQuota } from "../../lib/hostingDatabaseQuota.js";
import {
  assertMappableCustomerDomain,
  mappingDomainId,
  mappingDomainName,
} from "../../lib/hostingCustomerDomain.js";
import { unwrapItems } from "../../lib/unwrapItems.js";
import {
  allocateStagingSubdomain,
  stagingHostnameTaken,
  stagingLabelFromDomain,
} from "../../lib/stagingSubdomain.js";

const router = express.Router();

const extractCollection = <T,>(value: any): T[] => {
  if (Array.isArray(value)) {
    return value;
  }

  if (Array.isArray(value?.items)) {
    return value.items;
  }

  if (Array.isArray(value?.results)) {
    return value.results;
  }

  return [];
};

function parsePlanFeatures(value: any): Record<string, any> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return typeof value === "object" ? value : {};
}

function getPlanResource(features: Record<string, any>, resourceName: string): any {
  const resources = features?.resources;
  const normalizedName = resourceName.toLowerCase();

  if (Array.isArray(resources)) {
    return resources.find((resource) => String(resource?.name ?? "").toLowerCase() === normalizedName) ?? null;
  }

  if (resources && typeof resources === "object") {
    const exact = resources[resourceName] ?? resources[normalizedName];
    if (exact) return exact;

    const matchedKey = Object.keys(resources).find((key) => key.toLowerCase() === normalizedName);
    return matchedKey ? resources[matchedKey] : null;
  }

  return null;
}

function isResellerPlanFeatures(features: Record<string, any>): boolean {
  const customersResource = getPlanResource(features, "customers");
  if (!customersResource) return false;

  const total = readNumber(customersResource?.total);
  return total === null || total > 0;
}

function withHostingPlanMetadata(row: any): any {
  const planFeatures = parsePlanFeatures(row.plan_features);
  return {
    ...row,
    plan_features: planFeatures,
    is_reseller_plan: isResellerPlanFeatures(planFeatures),
  };
}

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

function readBooleanQuery(value: unknown): boolean | undefined {
  if (typeof value === "string") {
    if (["1", "true", "yes", "on"].includes(value.toLowerCase())) return true;
    if (["0", "false", "no", "off"].includes(value.toLowerCase())) return false;
  }
  return undefined;
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeBandwidthBytes(value: unknown): number | null {
  const scalar = readNumber(value);
  if (scalar !== null) {
    return scalar;
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return readNumber(record.bandwidth ?? record.usage ?? record.used ?? record.bytes);
  }

  return null;
}

function getCurrentMonthUtcRange(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  return {
    start: start.toISOString(),
    end: now.toISOString(),
  };
}

function aggregateMetricsResponse(response: any, range: { start: string; end: string }, granularity: "hour" | "day") {
  const items = extractCollection<any>(response);
  const totals = items.reduce(
    (acc, item) => {
      acc.bytesReceived += readNumber(item?.bytesReceived) ?? 0;
      acc.bytesSent += readNumber(item?.bytesSent) ?? 0;
      acc.uniqueHits += readNumber(item?.uniqueHits) ?? 0;
      acc.botHits += readNumber(item?.botHits) ?? 0;
      acc.totalHits += readNumber(item?.totalHits) ?? 0;
      return acc;
    },
    {
      bytesReceived: 0,
      bytesSent: 0,
      uniqueHits: 0,
      botHits: 0,
      totalHits: 0,
    },
  );

  return {
    ...range,
    granularity,
    items,
    ...totals,
    totalBytes: totals.bytesReceived + totals.bytesSent,
  };
}

/**
 * GET /api/hosting/plans
 * List active hosting plans
 */
router.get("/plans", async (req: Request, res: Response) => {
  const { organizationId } = (req as AuthenticatedRequest).user;
  try {
    // trial_eligible must match the prior-trial check in HostingBillingService.createInitialPurchaseCharge.
    const result = await query(
      `SELECT hp.id, hp.enhance_plan_id, hp.name, hp.description, hp.features, hp.service_type,
              hp.price_monthly, hp.trial_days,
              NOT EXISTS (
                SELECT 1 FROM hosting_subscriptions hs
                WHERE hs.organization_id = $1 AND hs.plan_id = hp.id AND hs.trial_ends_at IS NOT NULL
              ) AS trial_eligible
       FROM hosting_plans hp WHERE hp.is_active = true ORDER BY hp.price_monthly ASC`,
      [organizationId]
    );
    const plans = result.rows.map((row: any) => {
      const planFeatures = parsePlanFeatures(row.features);
      return {
        ...row,
        features: planFeatures,
        is_reseller_plan: isResellerPlanFeatures(planFeatures),
      };
    });
    res.json({ plans });
  } catch (error) {
    console.error("Failed to get hosting plans:", error);
    res.status(500).json({ error: "Failed to get hosting plans" });
  }
});

/**
 * GET /api/hosting/regions
 * Return server groups from Enhance as regions
 */
router.get("/regions", requireOrgPermission("hosting_view"), async (_req: Request, res: Response) => {
  try {
    const regions = await EnhanceService.getServerGroups();
    res.json({ regions: Array.isArray(regions) ? regions : [] });
  } catch (error: any) {
    console.error("Failed to get hosting regions (non-fatal):", error?.message || error);
    res.json({ regions: [] });
  }
});

/**
 * GET /api/hosting/staging-domain
 * Return the platform staging domain suffix for free subdomains
 */
router.get("/staging-domain", requireOrgPermission("hosting_view"), async (_req: Request, res: Response) => {
  try {
    const stagingDomain = await EnhanceService.getStagingDomain(config.ENHANCE_MASTER_ORG_ID);
    res.json({ stagingDomain: stagingDomain || null });
  } catch (error: any) {
    console.error("Failed to get staging domain (non-fatal):", error?.message || error);
    res.json({ stagingDomain: null });
  }
});

/**
 * GET /api/hosting/staging-subdomain
 * Assign a random staging hostname that Enhance does not already have.
 */
router.get("/staging-subdomain", requireOrgPermission("hosting_view"), async (_req: Request, res: Response) => {
  try {
    if (!config.ENHANCE_MASTER_ORG_ID) {
      return res.status(400).json({
        error: "Free staging domains are not currently configured.",
      });
    }

    const stagingDomain = await EnhanceService.getStagingDomain(config.ENHANCE_MASTER_ORG_ID);
    const suffix = stagingDomain ? stagingDomain.trim().toLowerCase() : "";
    if (!suffix) {
      return res.status(400).json({
        error: "Free staging domains are not currently configured.",
      });
    }

    const masterOrgId = config.ENHANCE_MASTER_ORG_ID;
    const allocated = await allocateStagingSubdomain({
      suffix,
      isTaken: (fqdn) => stagingHostnameTaken(masterOrgId, fqdn),
    });
    if (!allocated) {
      return res.status(503).json({
        error: "Could not assign a unique staging domain. Try again.",
      });
    }

    res.json(allocated);
  } catch (error: any) {
    console.error("Failed to allocate staging subdomain:", error?.message || error);
    res.status(503).json({
      error: "Could not verify staging domain availability. Try again.",
    });
  }
});

/**
 * GET /api/hosting/nameservers
 * Return DNS pool IPs, DNS-role servers, and branding nameserver hostnames
 * for domain configuration at the registrar.
 */
router.get("/nameservers", requireOrgPermission("hosting_view"), async (_req: Request, res: Response) => {
  try {
    const nameservers = await EnhanceService.getDnsNameservers();
    res.json(nameservers);
  } catch (error: any) {
    console.error("Failed to get DNS nameservers (non-fatal):", error?.message || error);
    res.json({ ips: [], servers: [], nameservers: [] });
  }
});

/**
 * GET /api/hosting/services
 * List organization's hosting subscriptions
 */
router.get("/services", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const { organizationId } = (req as AuthenticatedRequest).user;
  try {
    const result = await query(
      `SELECT hs.id, hs.domain, hs.status, hs.primary_ip, hs.next_billing_at, hs.created_at, hs.cancelled_at,
              hs.trial_ends_at, hs.trial_converted_at, hs.settings,
              hs.enhance_website_id, hs.enhance_subscription_id, org.enhance_customer_id AS enhance_customer_org_id,
              hp.id as plan_id, hp.name as plan_name, hp.service_type, hp.price_monthly, hp.enhance_plan_id,
              hp.features AS plan_features
       FROM hosting_subscriptions hs
       LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
       LEFT JOIN organizations org ON org.id = hs.organization_id
       WHERE hs.organization_id = $1
       ORDER BY hs.created_at DESC`,
      [organizationId]
    );

    // Retroactively sync primary IP from Enhance for subscriptions missing it
    const rowsNeedingSync = result.rows.filter(
      (row: any) =>
        !row.primary_ip &&
        row.enhance_website_id &&
        !classifyHostingSubscription(row).isEnded
    );
    if (rowsNeedingSync.length > 0) {
      const syncResults = await Promise.allSettled(
        rowsNeedingSync.map(async (row: any) => {
          const orgId = row.enhance_customer_org_id || config.ENHANCE_MASTER_ORG_ID;
          const website = await EnhanceService.getWebsite(orgId, String(row.enhance_website_id));
          const serverIps = Array.isArray(website?.serverIps) ? website.serverIps : [];
          const ip = serverIps.find((ip: any) => ip.isPrimary)?.ip || serverIps[0]?.ip || null;
          if (ip) {
            await query(
              `UPDATE hosting_subscriptions SET primary_ip = $1, updated_at = NOW() WHERE id = $2`,
              [ip, row.id]
            );
            row.primary_ip = ip;
          }
        })
      );
      for (const r of syncResults) {
        if (r.status === 'rejected') {
          console.error('[Hosting] Failed to sync primary IP from Enhance (non-fatal):', r.reason?.message || r.reason);
        }
      }
    }

    res.json({ services: result.rows.map((row: any) => presentCustomerHostingService(withHostingPlanMetadata(row))) });
  } catch (error) {
    console.error("Failed to get hosting services:", error);
    res.status(500).json({ error: "Failed to get hosting services" });
  }
});

/**
 * GET /api/hosting/services/:id
 * Get a single hosting subscription detail
 */
router.get("/services/:id", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;
  try {
    const result = await query(
      `SELECT hs.*, hp.name as plan_name, hp.service_type, hp.price_monthly, hp.enhance_plan_id,
              hp.features AS plan_features
       FROM hosting_subscriptions hs
       LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
       WHERE hs.id = $1 AND hs.organization_id = $2 AND hs.status <> 'cancelled'`,
      [id, organizationId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Service not found" });
    }

    const raw = withHostingPlanMetadata(result.rows[0]);
    const service = presentCustomerHostingService(raw);

    // Retroactively sync primary IP from Enhance if missing
    if (!service.primary_ip && service.enhance_website_id && !service.is_ended) {
      try {
        const enhanceOrgId = getEnhanceWebsiteOrgId(raw);
        const website = await EnhanceService.getWebsite(enhanceOrgId, String(service.enhance_website_id));
        const serverIps = Array.isArray(website?.serverIps) ? website.serverIps : [];
        const syncedIp = serverIps.find((ip: any) => ip.isPrimary)?.ip || serverIps[0]?.ip || null;
        if (syncedIp) {
          await query(
            `UPDATE hosting_subscriptions SET primary_ip = $1, updated_at = NOW() WHERE id = $2`,
            [syncedIp, service.id]
          );
          service.primary_ip = syncedIp;
        }
      } catch (syncError: any) {
        console.error(`[Hosting] Failed to retroactively sync primary IP for subscription ${id}:`, syncError.message);
      }
    }

    res.json({ service });
  } catch (error) {
    console.error("Failed to get hosting service:", error);
    res.status(500).json({ error: "Failed to get hosting service" });
  }
});

/**
 * GET /api/hosting/services/:id/database-capabilities
 * Probe the website's `canUse` block to determine which database flavors are available.
 * Returns `{ capabilities: { mysqlKind, postgresql }, connectionInfo: { mysqlTcpIp, postgresqlTcpIp, unixUser }, databaseLimits: { mysql, postgresql } }`.
 * On any failure, returns nulls so the frontend can render an empty state.
 */
router.get("/services/:id/database-capabilities", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;
  try {
    const subscription = await getHostingSubscriptionForOrganization(id, organizationId);
    if (!subscription) {
      return res.status(404).json({ error: "Service not found" });
    }
    if (!subscription.enhance_website_id) {
      return res.json({ capabilities: { mysqlKind: null, postgresql: false } });
    }
    const enhanceOrgId = getEnhanceWebsiteOrgId(subscription as any);

    // Fetch the website capabilities and the live per-flavor database quotas in
    // parallel. The quota lookup fails open (returns unlimited) on Enhance errors.
    const [website, mysqlQuota, postgresqlQuota] = await Promise.all([
      EnhanceService.getWebsite(enhanceOrgId, String(subscription.enhance_website_id)),
      getDatabaseQuota(subscription as any, "mysqlDbs"),
      getDatabaseQuota(subscription as any, "postgresqlDbs"),
    ]);

    const canUse = (website as any)?.canUse ?? {};
    const mysqlKind = typeof canUse.mysqlKind === "string" && canUse.mysqlKind ? canUse.mysqlKind : null;
    const postgresql = canUse.postgresql === true;
    // ServerIp = { ip, isPrimary }. Prefer the primary IP, falling back to the first entry.
    const firstIp = (ips: any): string | null => {
      if (!Array.isArray(ips) || ips.length === 0) return null;
      const pick = ips.find((entry: any) => entry && typeof entry === "object" && entry.isPrimary) ?? ips[0];
      if (typeof pick === "string") return pick;
      return pick?.ip ?? pick?.address ?? null;
    };
    const connectionInfo = {
      mysqlTcpIp: firstIp((website as any)?.dbServerIps ?? (website as any)?.serverIps),
      postgresqlTcpIp: firstIp((website as any)?.postgresqlServerIps),
      unixUser: typeof (website as any)?.unixUser === "string" ? (website as any).unixUser : null,
    };
    const databaseLimits: Record<"mysql" | "postgresql", DatabaseQuota> = {
      mysql: mysqlQuota,
      postgresql: postgresqlQuota,
    };
    return res.json({ capabilities: { mysqlKind, postgresql }, connectionInfo, databaseLimits });
  } catch (error: any) {
    console.error("Failed to get database capabilities:", error);
    return res.json({ capabilities: { mysqlKind: null, postgresql: false } });
  }
});

/**
 * GET /api/hosting/services/:id/billing
 * Return subscription-scoped hosting billing status, cycles, invoices, and refunds.
 */
router.get("/services/:id/billing", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;

  try {
    const serviceResult = await query(
      `SELECT hs.id, hs.organization_id, hs.status, hs.domain, hs.next_billing_at, hs.last_billed_at,
              hp.name as plan_name, hp.price_monthly
       FROM hosting_subscriptions hs
       LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
       WHERE hs.id = $1 AND hs.organization_id = $2`,
      [id, organizationId]
    );

    if (serviceResult.rows.length === 0) {
      return res.status(404).json({ error: "Service not found" });
    }

    const service = serviceResult.rows[0];
    const [cyclesResult, refundsResult] = await Promise.all([
      query(
        `SELECT hbc.id, hbc.cycle_type, hbc.period_start, hbc.period_end, hbc.amount,
                hbc.currency, hbc.status, hbc.failure_reason, hbc.payment_transaction_id,
                hbc.invoice_id, hbc.refunded_amount, hbc.created_at,
                bi.invoice_number
         FROM hosting_billing_cycles hbc
         LEFT JOIN billing_invoices bi ON bi.id = hbc.invoice_id
         WHERE hbc.organization_id = $1
           AND hbc.hosting_subscription_id = $2
         ORDER BY hbc.period_start DESC
         LIMIT 24`,
        [organizationId, id]
      ),
      query(
        `SELECT id, amount, currency, reason, status, original_transaction_id,
                original_hosting_billing_cycle_id, created_at, updated_at
         FROM refunds
         WHERE organization_id = $1
           AND original_hosting_subscription_id = $2
         ORDER BY created_at DESC
         LIMIT 24`,
        [organizationId, id]
      ),
    ]);

    const latestFailedCycle = cyclesResult.rows.find((cycle: any) => cycle.status === 'failed');
    const nextBillingAt = service.next_billing_at ? new Date(service.next_billing_at) : null;
    const paymentStatus =
      service.status === 'suspended' && latestFailedCycle
        ? 'past_due'
        : nextBillingAt && nextBillingAt.getTime() <= Date.now()
          ? 'due'
          : 'current';

    res.json({
      billing: {
        subscriptionId: service.id,
        domain: service.domain,
        planName: service.plan_name,
        renewalAmount: service.price_monthly ? parseFloat(service.price_monthly) : 0,
        currency: 'USD',
        status: service.status,
        paymentStatus,
        nextBillingAt: service.next_billing_at,
        lastBilledAt: service.last_billed_at,
        latestFailureReason: latestFailedCycle?.failure_reason ?? null,
        cycles: cyclesResult.rows.map((cycle: any) => ({
          ...cycle,
          amount: parseFloat(cycle.amount),
          refunded_amount: parseFloat(cycle.refunded_amount ?? 0),
        })),
        refunds: refundsResult.rows.map((refund: any) => ({
          ...refund,
          amount: parseFloat(refund.amount),
        })),
      },
    });
  } catch (error: any) {
    console.error("Failed to get hosting billing:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get hosting billing" });
  }
});

/**
 * GET /api/hosting/services/:id/bandwidth
 * Get bandwidth usage for a hosting subscription (proxy to Enhance)
 */
router.get(
  "/services/:id/bandwidth",
  requireOrgPermission("hosting_view"),
  async (req: Request, res: Response) => {
    const { organizationId } = (req as AuthenticatedRequest).user;
    const { id } = req.params;

    try {
      const subscription = await getHostingSubscriptionForOrganization(id, organizationId);
      if (!subscription) {
        return res.status(404).json({ error: "Service not found" });
      }

      if (!subscription.enhance_subscription_id) {
        return res.json({ bandwidth: null });
      }

      const enhanceOrgId = getEnhanceWebsiteOrgId(subscription as any);
      const subId = String(subscription.enhance_subscription_id);
      const refreshCache = readBooleanQuery(req.query.refreshCache);
      const metricsRange = getCurrentMonthUtcRange();

      // Fetch subscription-level current-month bandwidth, quota, and website metrics in parallel.
      const [rawBandwidth, subscriptionDetails, metricsResult] = await Promise.all([
        EnhanceService.getSubscriptionBandwidth(enhanceOrgId, subId, { refreshCache }),
        EnhanceService.getSubscription(enhanceOrgId, subId).catch(() => null),
        subscription.enhance_website_id
          ? EnhanceService.getWebsiteMetrics(enhanceOrgId, String(subscription.enhance_website_id), {
              ...metricsRange,
              granularity: "day",
            }).catch((error) => ({ __error: error?.message || "Failed to load website metrics" }))
          : Promise.resolve(null),
      ]);

      const used = normalizeBandwidthBytes(rawBandwidth);

      // Extract transfer quota and tracked usage from the subscription resources.
      let limit: number | null = null;
      let transferTrackedUsageBytes: number | null = null;
      if (subscriptionDetails?.resources && Array.isArray(subscriptionDetails.resources)) {
        const transferResource = subscriptionDetails.resources.find(
          (r: any) => String(r?.name ?? "").toLowerCase() === "transfer"
        );
        if (transferResource) {
          // total is null/undefined when the plan has unlimited transfer
          limit = readNumber(transferResource.total);
          transferTrackedUsageBytes = readNumber(transferResource.usage);
        }
      }

      const metricsMonthToDate = metricsResult && !(metricsResult as any).__error
        ? aggregateMetricsResponse(metricsResult, metricsRange, "day")
        : null;

      const percentage = used !== null && limit !== null && limit > 0
        ? Math.round((used / limit) * 10000) / 100
        : null;

      res.json({
        bandwidth: used !== null || limit !== null || transferTrackedUsageBytes !== null || metricsMonthToDate
          ? {
              // Backward-compatible names used by the existing card.
              used,
              limit,
              percentage,

              // Explicit Enhance/OpenAPI names for the richer Overview UI.
              monthlyTransferBytes: used,
              transferQuotaBytes: limit,
              transferUnlimited: limit === null,
              transferTrackedUsageBytes,
              refreshRequested: refreshCache === true,
              cacheNote: "Usage figures update automatically.",
              billingPeriod: {
                label: "Current calendar month",
                source: "Enhance subscription bandwidth endpoint",
              },
              resellerNote: "For reseller plans, the usage shown may cover all subscriptions under your account.",
              metricsMonthToDate,
              metricsError: metricsResult && (metricsResult as any).__error ? (metricsResult as any).__error : null,
            }
          : null,
      });
    } catch (error: any) {
      console.error("Failed to get hosting bandwidth:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get hosting bandwidth" });
    }
  }
);

/**
 * POST /api/hosting/purchase
 * Purchase a hosting subscription
 */
router.post("/purchase", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const { id: userId, organizationId } = (req as AuthenticatedRequest).user;
  const { useStagingDomain, ...body } = req.body ?? {};
  const wantsStagingDomain = useStagingDomain === true;

  // Validate input shape. regionId is optional but, when present, must be a
  // non-empty string (it is resolved against the plan's allowed server groups
  // further below, before being sent to Enhance).
  const planId = typeof body?.planId === 'string' ? body.planId.trim() : '';
  const domainRaw = typeof body?.domain === 'string' ? body.domain.trim() : '';
  const regionId = typeof body?.regionId === 'string' && body.regionId.trim()
    ? body.regionId.trim()
    : undefined;
  const checkoutAdjustments = parseCheckoutAdjustments(body);

  if (!planId || !domainRaw) {
    return res.status(400).json({ error: "planId and domain are required" });
  }

  const requestedDomain = domainRaw.toLowerCase();
  let purchaseStagingLabel: string | undefined;

  // Staging-domain purchases: the plan must include the stagingWebsites
  // resource (Enhance rejects staging-kind websites on plans without it),
  // reseller plans always need a real primary domain, and the submitted
  // domain must be a server-generated `{label}.{staging suffix}`.
  if (wantsStagingDomain) {
    const planResult = await query(
      `SELECT features FROM hosting_plans WHERE id = $1 AND is_active = true`,
      [planId]
    );
    if (planResult.rows.length === 0) {
      return res.status(404).json({ error: "Hosting plan not found" });
    }

    const planRow = planResult.rows[0];
    const planFeatures = parsePlanFeatures(planRow.features);
    if (isResellerPlanFeatures(planFeatures)) {
      return res.status(400).json({
        error: "Reseller plans require a real primary domain. Staging domains are not available for reseller purchases.",
      });
    }

    const stagingResource = getPlanResource(planFeatures, "stagingWebsites");
    const stagingTotal = readNumber(stagingResource?.total);
    if (!stagingResource || stagingTotal === null || stagingTotal <= 0) {
      return res.status(400).json({ error: "This plan does not include staging websites." });
    }

    const stagingSuffix = await EnhanceService.getStagingDomain(config.ENHANCE_MASTER_ORG_ID);
    const normalizedSuffix = stagingSuffix ? stagingSuffix.toLowerCase() : null;
    if (!normalizedSuffix) {
      return res.status(400).json({
        error: "Free staging domains are not currently configured. Please enter your own domain.",
      });
    }

    const stagingLabel = stagingLabelFromDomain(requestedDomain, normalizedSuffix);
    if (!stagingLabel) {
      return res.status(400).json({
        error: "Staging domains are assigned automatically. Request a new staging domain and try again.",
      });
    }

    if (!config.ENHANCE_MASTER_ORG_ID) {
      return res.status(400).json({
        error: "Free staging domains are not currently configured. Please enter your own domain.",
      });
    }

    let taken = false;
    try {
      taken = await stagingHostnameTaken(config.ENHANCE_MASTER_ORG_ID, requestedDomain);
    } catch (error: any) {
      console.error("Failed to verify staging domain:", error?.message || error);
      return res.status(503).json({
        error: "Could not verify staging domain availability. Try again.",
      });
    }
    if (taken) {
      return res.status(409).json({
        error: "That staging domain was just taken. Request a new staging domain and try again.",
      });
    }
    purchaseStagingLabel = stagingLabel;
  }

  let subscriptionId: string | undefined;
  let billingCycleId: string | undefined;

  try {
    const result = await transaction(async (client) => {
      return HostingBillingService.createInitialPurchaseCharge(client, {
        organizationId,
        userId,
        planId,
        domain: requestedDomain,
        couponCode: checkoutAdjustments.couponCode,
        taxCountry: checkoutAdjustments.taxCountry,
        taxRegion: checkoutAdjustments.taxRegion,
      });
    });

    // Remote Enhance provisioning runs through the durable provisioning queue
    // (provisioning_jobs): the job handler performs every Enhance call and the
    // local activation. Drained inline so the response contract is unchanged;
    // a failure leaves a retryable record in the admin provisioning queue.
    const { subscription } = result;
    subscriptionId = subscription.id;
    billingCycleId = result.billingCycleId ?? undefined;

    const provisioningJob = await enqueueProvisioningJob({
      organizationId,
      provider: "enhance",
      action: "create",
      targetType: "hosting_subscription",
      targetId: subscription.id,
      payload: {
        subscriptionId: subscription.id,
        billingCycleId: result.billingCycleId ?? null,
        planId,
        domain: requestedDomain,
        regionId,
        userId,
        isTrial: result.isTrial,
        isStaging: wantsStagingDomain,
        stagingLabel: purchaseStagingLabel,
      },
      userId,
    });

    const outcome = await processProvisioningJobById(provisioningJob.id, {
      rescheduleOnFailure: false,
    });
    const provisioned = outcome.result;

    res.status(201).json({
      subscription: {
        ...subscription,
        status: "active",
        domain: requestedDomain,
      },
      invoiceId: provisioned.invoiceId ?? null,
      isTrial: result.isTrial,
      credentialsCreated: provisioned.credentialsCreated === true,
      credentialsEmailed: provisioned.credentialsEmailed === true,
      ownerAssigned: provisioned.ownerAssigned,
      ownerAssignmentWarning: provisioned.ownerAssignmentWarning ?? null,
    });
  } catch (error: any) {
    // Charge-stage failures (insufficient wallet balance, invalid coupon)
    // happen before any subscription or billing cycle is inserted, so they
    // can return directly — the cleanup below would be a no-op. The
    // insufficient_balance code lets the store redirect to /billing even in
    // production, where sendSafeErrorResponse would mask the message.
    if (error instanceof HostingBillingPaymentError) {
      return res.status(error.statusCode).json({
        error: error.message,
        code: "insufficient_balance",
      });
    }
    if (error instanceof HostingBillingRequestError) {
      return res.status(error.statusCode).json({ error: error.message });
    }

    console.error("Hosting purchase failed:", error);

    // The provisioning handler merges remote ids into the subscription's
    // settings as it creates them, so this cleanup works no matter which
    // provisioning step failed (inline or on a later background retry).
    let provisionSettings: Record<string, any> = {};
    if (subscriptionId) {
      try {
        const settingsResult = await query(
          `SELECT settings FROM hosting_subscriptions WHERE id = $1`,
          [subscriptionId],
        );
        provisionSettings = settingsResult.rows[0]?.settings ?? {};
      } catch (settingsError) {
        console.error("Failed to load subscription settings for cleanup:", settingsError);
      }
    }
    const enhanceCustomerOrgId =
      typeof provisionSettings.enhance_customer_id === "string"
        ? provisionSettings.enhance_customer_id
        : undefined;
    const remoteEnhanceWebsiteId =
      typeof provisionSettings.enhance_website_id === "string"
        ? provisionSettings.enhance_website_id
        : undefined;
    const remoteEnhanceSubscriptionId =
      typeof provisionSettings.enhance_subscription_id === "string"
        ? provisionSettings.enhance_subscription_id
        : undefined;
    const createdRemoteSubscription = provisionSettings.created_remote_subscription === true;

    let remoteCleanupOk = true;
    const hadRemoteResources = Boolean(
      (enhanceCustomerOrgId && remoteEnhanceWebsiteId) ||
        (enhanceCustomerOrgId && remoteEnhanceSubscriptionId && createdRemoteSubscription),
    );

    if (enhanceCustomerOrgId && remoteEnhanceWebsiteId) {
      try {
        await EnhanceService.deleteWebsite(enhanceCustomerOrgId, remoteEnhanceWebsiteId);
      } catch (cleanupError) {
        remoteCleanupOk = false;
        console.error("Failed to cleanup Enhance website after purchase error:", cleanupError);
      }
    }

    if (enhanceCustomerOrgId && remoteEnhanceSubscriptionId && createdRemoteSubscription) {
      try {
        await EnhanceService.deleteSubscription(enhanceCustomerOrgId, remoteEnhanceSubscriptionId, { force: true });
      } catch (cleanupError) {
        remoteCleanupOk = false;
        console.error("Failed to cleanup Enhance subscription after purchase error:", cleanupError);
      }
    }

    // Unfulfilled purchases (nothing left on Enhance, or cleanup succeeded)
    // end as cancelled so they do not stick on Needs Attention. Keep
    // status=error only when remote leftovers could not be cleaned up.
    if (subscriptionId) {
      const reconciliationRequired = hadRemoteResources && !remoteCleanupOk;
      const nextStatus = reconciliationRequired ? "error" : "cancelled";
      try {
        await query(
          `UPDATE hosting_subscriptions
           SET status = $3::varchar,
               cancelled_at = CASE
                 WHEN $3::varchar = 'cancelled' THEN COALESCE(cancelled_at, now())
                 ELSE cancelled_at
               END,
               updated_at = now(),
               settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb
           WHERE id = $1`,
          [
            subscriptionId,
            JSON.stringify({
              enhance_customer_id: enhanceCustomerOrgId || null,
              enhance_subscription_id: remoteEnhanceSubscriptionId || null,
              enhance_website_id: remoteEnhanceWebsiteId || null,
              provisioning_error: error?.message || "Hosting purchase failed",
              enhance_error_status: error?.statusCode || null,
              enhance_error_body: error?.responseBody || null,
              reconciliation_required: reconciliationRequired,
            }),
            nextStatus,
          ]
        );
      } catch (subUpdateError) {
        console.error("Failed to update subscription after purchase failure:", subUpdateError);
      }
    }

    if (billingCycleId) {
      try {
        await query(
          `UPDATE hosting_billing_cycles
           SET status = 'cancelled',
               failure_reason = $2,
               updated_at = now()
           WHERE id = $1`,
          [billingCycleId, error?.message || "Hosting purchase failed"]
        );
      } catch (cycleUpdateError) {
        console.error("Failed to cancel hosting billing cycle after purchase error:", cycleUpdateError);
      }
    }

    // Compensating credit only when remote resources are confirmed gone (or
    // never created). Fail-closed if Enhance cleanup failed — avoid free hosting.
    if (subscriptionId && billingCycleId && (!hadRemoteResources || remoteCleanupOk)) {
      try {
        const cycleResult = await query(
          `SELECT amount FROM hosting_billing_cycles WHERE id = $1 AND organization_id = $2`,
          [billingCycleId, organizationId],
        );
        const amount = cycleResult.rows.length > 0
          ? parseFloat(cycleResult.rows[0].amount)
          : NaN;
        if (Number.isFinite(amount) && amount > 0) {
          await transaction(async (rollbackClient) => {
            await rollbackClient.query(
              `INSERT INTO wallets (organization_id, balance, currency)
               VALUES ($1, 0, 'USD')
               ON CONFLICT (organization_id) DO NOTHING`,
              [organizationId]
            );
            const walletResult = await rollbackClient.query(
              `SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE`,
              [organizationId]
            );
            if (walletResult.rows.length === 0) {
              throw new Error("Wallet not found during purchase rollback");
            }
            const wallet = walletResult.rows[0];
            const balanceBefore = parseFloat(wallet.balance);
            const balanceAfter = Number((balanceBefore + amount).toFixed(6));
            await rollbackClient.query(
              `UPDATE wallets SET balance = $1, updated_at = now() WHERE id = $2`,
              [balanceAfter, wallet.id]
            );
            await rollbackClient.query(
              `INSERT INTO payment_transactions (organization_id, amount, payment_method, payment_provider, status, description, metadata)
               VALUES ($1, $2, 'wallet_credit', 'internal', 'refunded', $3, $4)`,
              [
                organizationId,
                amount,
                "Hosting purchase rollback",
                JSON.stringify({
                  reason: error.message,
                  wallet_type: 'main',
                  hosting_subscription_id: subscriptionId,
                  hosting_billing_cycle_id: billingCycleId || null,
                  balance_before: balanceBefore,
                  balance_after: balanceAfter,
                }),
              ]
            );
          });
        }
      } catch (rollbackError) {
        console.error("Failed to rollback hosting purchase:", rollbackError);
      }
    } else if (subscriptionId && hadRemoteResources && !remoteCleanupOk) {
      console.error(
        `CRITICAL: Hosting purchase failed and Enhance cleanup failed for subscription ${subscriptionId} — wallet was NOT auto-refunded (reconciliation_required)`,
      );
    }

    sendSafeErrorResponse(res, error, error?.statusCode || 500, { fallbackMessage: "Hosting purchase failed" });
  }
});

/**
 * POST /api/hosting/services/:id/convert-trial
 * Charge the main wallet and convert an unconverted trial to a paid plan.
 */
router.post("/services/:id/convert-trial", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const { id: userId, organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;

  try {
    const result = await transaction(async (client) => {
      return HostingBillingService.convertTrialCharge(client, {
        subscriptionId: id,
        organizationId,
        userId,
      });
    });

    let invoiceId: string | null = null;
    try {
      invoiceId = await HostingBillingService.ensureInvoiceForCycle(result.billingCycleId, userId);
    } catch (invoiceError) {
      console.error("Failed to create hosting trial conversion invoice (non-fatal):", invoiceError);
    }

    await logActivity({
      userId,
      organizationId,
      eventType: "hosting.trial.converted",
      entityType: "hosting_subscription",
      entityId: id,
      message: `Converted hosting trial ${result.planName} for ${result.subscription.domain}`,
      status: "success",
      metadata: {
        hosting_billing_cycle_id: result.billingCycleId,
        invoice_id: invoiceId,
      },
    });

    try {
      const authUser = (req as AuthenticatedRequest).user;
      await sendHostingTrialConvertedEmail({
        to: authUser.email,
        displayName: authUser.name,
        domain: result.subscription.domain,
        planName: result.planName,
        priceMonthly: result.amount,
        nextBillingAt: result.nextBillingAt.toLocaleDateString(),
      });
    } catch (emailError) {
      console.error("Failed to send hosting trial converted email:", emailError);
    }

    res.json({
      success: true,
      invoiceId,
      subscription: result.subscription,
    });
  } catch (error: any) {
    if (error instanceof HostingBillingPaymentError || error instanceof HostingBillingRequestError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error("Failed to convert hosting trial:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to convert hosting trial" });
  }
});

/**
 * POST /api/hosting/services/:id/cancel
 * Cancel a hosting subscription
 */
router.post("/services/:id/cancel", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const { id: userId, organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;

  try {
    const result = await query(
      `SELECT hs.*, org.enhance_customer_id AS enhance_customer_org_id,
              hp.features AS plan_features
       FROM hosting_subscriptions hs
       JOIN organizations org ON org.id = hs.organization_id
       LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
       WHERE hs.id = $1 AND hs.organization_id = $2`,
      [id, organizationId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Service not found" });
    }
    const sub = withHostingPlanMetadata(result.rows[0]);
    const enhanceCustomerOrgId = sub.enhance_customer_org_id;

    if (!enhanceCustomerOrgId && (sub.enhance_website_id || sub.enhance_subscription_id)) {
      return res.status(500).json({
        error: "Cannot cancel: organization is missing Enhance customer ID. Contact support.",
      });
    }

    if (sub.status === 'cancelled') {
      return res.status(400).json({ error: "Subscription is already cancelled" });
    }

    // Durable terminate job — the handler performs both Enhance deletes and
    // the local cancellation. Drained inline so the response contract is
    // unchanged; a provider failure leaves a retryable record in the admin
    // provisioning queue.
    const terminateJob = await enqueueProvisioningJob({
      organizationId,
      provider: "enhance",
      action: "terminate",
      targetType: "hosting_subscription",
      targetId: id,
      payload: {
        subscriptionId: id,
        userId,
        domain: sub.domain,
      },
      userId,
    });

    try {
      await processProvisioningJobById(terminateJob.id, {
        rescheduleOnFailure: false,
      });
    } catch (enhanceErr: any) {
      const failedStep = enhanceErr?.failedStep === "delete_subscription"
        ? "delete_subscription"
        : "delete_website";
      const statusCode = enhanceErr instanceof EnhanceApiError
        ? (enhanceErr.statusCode || 502)
        : 502;
      const errorMessage = enhanceErr instanceof Error ? enhanceErr.message : "unknown error";

      await logActivity({
        userId,
        organizationId,
        eventType: "hosting.cancel.failed",
        entityType: "hosting_subscription",
        entityId: id,
        message: `Failed to delete Enhance ${failedStep === "delete_website" ? "website" : "subscription"} during cancellation`,
        status: "error",
        metadata: {
          failed_step: failedStep,
          enhance_org_id: enhanceCustomerOrgId,
          enhance_website_id: sub.enhance_website_id ?? null,
          enhance_subscription_id: sub.enhance_subscription_id ?? null,
          error: errorMessage,
        },
      });

      return res.status(statusCode).json({
        error: `Failed to delete Enhance ${failedStep === "delete_website" ? "website" : "subscription"}: ${errorMessage}`,
        failed_step: failedStep,
      });
    }

    let refundId: string | null = null;
    try {
      refundId = await RefundService.createProratedHostingRefund(id, userId);
    } catch (refundError) {
      console.error("Failed to create prorated hosting refund (non-fatal):", refundError);
    }

    await logActivity({
      userId,
      organizationId,
      eventType: "hosting.cancel.completed",
      entityType: "hosting_subscription",
      entityId: id,
      message: `Cancelled hosting subscription${refundId ? ` with prorated refund` : ''}`,
      status: "success",
      metadata: { refund_id: refundId },
    });

    try {
      let refundAmount: number | null = null;
      let refundCurrency = "USD";
      if (refundId) {
        const refundResult = await query(
          `SELECT amount, currency FROM refunds WHERE id = $1`,
          [refundId]
        );
        if (refundResult.rows.length > 0) {
          refundAmount = refundResult.rows[0].amount;
          refundCurrency = refundResult.rows[0].currency || "USD";
        }
      }
      const authUser = (req as AuthenticatedRequest).user;
      await sendHostingCancelledEmail({
        to: authUser.email,
        displayName: authUser.name,
        domain: sub.domain,
        refundAmount,
        refundCurrency,
      });
    } catch (emailError) {
      console.error("Failed to send hosting cancellation email:", emailError);
    }

    res.json({ success: true, refund_id: refundId });
  } catch (error: any) {
    console.error("Failed to cancel hosting service:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to cancel hosting service" });
  }
});

/**
 * POST /api/hosting/services/:id/push-live
 * Map a customer-owned domain, set it primary, then convert staging → live.
 * Enhance push-live has no domain body (OAS); the hostname is required here.
 */
router.post("/services/:id/push-live", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const { id: userId, organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;

  try {
    const result = await query(
      `SELECT hs.*, org.enhance_customer_id AS enhance_customer_org_id
       FROM hosting_subscriptions hs
       JOIN organizations org ON org.id = hs.organization_id
       WHERE hs.id = $1 AND hs.organization_id = $2`,
      [id, organizationId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Service not found" });
    }
    const sub = result.rows[0];

    const settings = parsePlanFeatures(sub.settings);
    if (settings.website_kind !== "staging") {
      return res.status(400).json({ error: "This website is not a staging website" });
    }

    if (sub.status !== "active") {
      return res.status(400).json({ error: "Subscription is not active" });
    }

    const enhanceCustomerOrgId = sub.enhance_customer_org_id;
    if (!enhanceCustomerOrgId || !sub.enhance_website_id) {
      return res.status(400).json({
        error: "Cannot make website live: provisioning is not complete. Contact support.",
      });
    }

    const websiteId = String(sub.enhance_website_id);
    const mapped = await assertMappableCustomerDomain(enhanceCustomerOrgId, req.body?.domain, {
      allowWebsiteId: websiteId,
    });
    if (!mapped.ok) {
      return res.status(400).json({
        error: "error" in mapped ? mapped.error : "Invalid domain",
      });
    }
    const liveDomain = mapped.hostname;

    const existingMappings = unwrapItems(
      await EnhanceService.getWebsiteDomainMappings(enhanceCustomerOrgId, websiteId),
    );
    let domainId = mappingDomainId(
      existingMappings.find((item) => mappingDomainName(item) === liveDomain),
    );

    const mapThenPrimary = async () => {
      if (!domainId) {
        const created = await EnhanceService.createWebsiteMappedDomain(
          enhanceCustomerOrgId,
          websiteId,
          { domain: liveDomain },
        );
        domainId = mappingDomainId(created);
        if (!domainId) {
          const refreshed = unwrapItems(
            await EnhanceService.getWebsiteDomainMappings(enhanceCustomerOrgId, websiteId),
          );
          domainId = mappingDomainId(
            refreshed.find((item) => mappingDomainName(item) === liveDomain),
          );
        }
      }
      if (!domainId) {
        throw new Error("Enhance did not return a domain mapping id");
      }
      await EnhanceService.updateWebsitePrimaryDomain(enhanceCustomerOrgId, websiteId, {
        domainId,
      });
    };

    const pushLive = async () => {
      try {
        await EnhanceService.pushWebsiteLive(enhanceCustomerOrgId, websiteId);
      } catch (enhanceErr: any) {
        if (enhanceErr instanceof EnhanceApiError && (enhanceErr.statusCode === 400 || enhanceErr.statusCode === 403)) {
          const err = new Error(
            enhanceErr.responseBody?.message
              || enhanceErr.message
              || "Enhance could not make this website live. Your plan may have no available websites resource.",
          );
          (err as any).statusCode = 400;
          throw err;
        }
        throw enhanceErr;
      }
    };

    let mappedAndPrimary = false;
    try {
      await mapThenPrimary();
      mappedAndPrimary = true;
    } catch (mapErr: any) {
      const stagingMapRejected =
        mapErr instanceof EnhanceApiError
        && (mapErr.statusCode === 400 || mapErr.statusCode === 403);
      if (!stagingMapRejected) throw mapErr;
    }

    try {
      await pushLive();
    } catch (liveErr: any) {
      if (liveErr?.statusCode === 400) {
        return res.status(400).json({ error: liveErr.message });
      }
      throw liveErr;
    }

    if (!mappedAndPrimary) {
      domainId = "";
      await mapThenPrimary();
    }

    await query(
      `UPDATE hosting_subscriptions
       SET domain = $2,
           settings = COALESCE(settings, '{}'::jsonb) || $3::jsonb,
           updated_at = now()
       WHERE id = $1`,
      [sub.id, liveDomain, JSON.stringify({ website_kind: null })]
    );

    await logActivity({
      userId,
      organizationId,
      eventType: "hosting.staging.push_live",
      entityType: "hosting_subscription",
      entityId: id,
      message: `Made staging website live on ${liveDomain}`,
      status: "success",
      metadata: {
        enhance_org_id: enhanceCustomerOrgId,
        enhance_website_id: sub.enhance_website_id,
        domain: liveDomain,
      },
    });

    res.json({ success: true, domain: liveDomain });
  } catch (error: any) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error("Failed to push hosting website live:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to make website live" });
  }
});

/**
 * POST /api/hosting/sso
 * Get an Enhance panel SSO link for the current organization
 */
router.post("/sso", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const { organizationId } = (req as AuthenticatedRequest).user;

  try {
    const orgResult = await query(
      `SELECT enhance_customer_id, enhance_member_id FROM organizations WHERE id = $1`,
      [organizationId]
    );
    if (orgResult.rows.length === 0) {
      return res.status(404).json({ error: "Organization not found" });
    }

    const enhanceCustomerOrgId = orgResult.rows[0].enhance_customer_id;
    if (!enhanceCustomerOrgId) {
      return res.status(400).json({ error: "Enhance customer not set up for this organization" });
    }

    let memberId = orgResult.rows[0].enhance_member_id;
    let memberIdWasStale = false;

    async function resolveMemberId(): Promise<{ ok: boolean; errorSent?: false } | { ok: false; errorSent: true; status: number; message: string }> {
      if (memberId) return { ok: true };
      try {
        const members = await EnhanceService.getOrgMembers(enhanceCustomerOrgId);
        const items = Array.isArray(members) ? members : (members?.items || []);
        const preferred = items.find((m: any) => Array.isArray(m.roles) && (m.roles.includes('Owner') || m.roles.includes('SuperAdmin')));
        memberId = preferred?.id || items?.[0]?.id;

        if (memberId) {
          await query(
            `UPDATE organizations SET enhance_member_id = $1 WHERE id = $2`,
            [memberId, organizationId]
          );
          return { ok: true };
        }
        return { ok: false, errorSent: false };
      } catch (memberError: any) {
        if (memberError instanceof EnhanceApiError) {
          const status = memberError.statusCode || 502;
          const message = memberError.statusCode === 403
            ? "Unable to access Enhance organization members. The API key may not have permission for this customer org."
            : `Unable to list Enhance organization members: ${memberError.message}`;
          return { ok: false, errorSent: true, status, message };
        }
        throw memberError;
      }
    }

    const memberResult = await resolveMemberId();
    if (!memberResult.ok) {
      if (memberResult.errorSent) {
        return res.status(memberResult.status).json({ error: memberResult.message });
      }
      return res.status(400).json({ error: "No Enhance member found for this organization" });
    }

    async function tryGetSsoUrl(): Promise<{ url: string } | { url: null; errorSent?: false } | { url: null; errorSent: true; status: number; message: string }> {
      try {
        const ssoResponse = await EnhanceService.getMemberSsoLink(enhanceCustomerOrgId, memberId) as string | { url?: string };
        const url = typeof ssoResponse === "string" ? ssoResponse : ssoResponse?.url;
        return url ? { url } : { url: null };
      } catch (ssoError: any) {
        // If member not found (404), clear stale member id and allow one retry
        if (ssoError instanceof EnhanceApiError && ssoError.statusCode === 404 && !memberIdWasStale) {
          console.log(`[SSO] Member ${memberId} not found in Enhance (404). Clearing stale member id and retrying...`);
          await query(
            `UPDATE organizations SET enhance_member_id = NULL WHERE id = $1`,
            [organizationId]
          );
          memberId = null;
          memberIdWasStale = true;
          return { url: null };
        }

        if (ssoError instanceof EnhanceApiError) {
          const status = ssoError.statusCode || 502;
          const message = ssoError.statusCode === 403
            ? "Unable to generate SSO link for this member. The API key may not have permission."
            : `Unable to generate SSO link: ${ssoError.message}`;
          return { url: null, errorSent: true, status, message };
        }
        throw ssoError;
      }
    }

    let ssoResult = await tryGetSsoUrl();

    // Retry once if the first attempt discovered a stale member id
    if (ssoResult.url === null && memberIdWasStale) {
      const retryMember = await resolveMemberId();
      if (!retryMember.ok) {
        if (retryMember.errorSent) {
          return res.status(retryMember.status).json({ error: retryMember.message });
        }
        return res.status(400).json({ error: "No Enhance member found for this organization" });
      }
      ssoResult = await tryGetSsoUrl();
    }

    if (!ssoResult.url) {
      if ('errorSent' in ssoResult && ssoResult.errorSent) {
        return res.status(ssoResult.status).json({ error: ssoResult.message });
      }
      return res.status(502).json({ error: "Enhance did not return an SSO link" });
    }

    res.json({ url: ssoResult.url });
  } catch (error: any) {
    console.error("Failed to get Enhance SSO link:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get SSO link" });
  }
});

export default router;
