/**
 * Provisioning job handlers — the dispatcher targets for
 * provisioningQueueService. Each handler performs the provider call AND the
 * local record update for one lifecycle action, and is written to be safe to
 * re-run: a retried job picks up where the last attempt left off instead of
 * duplicating provider resources.
 *
 * Secrets are never read from job payloads. The VPS root password lives only
 * in vps_instances.configuration.auth.password_enc (encrypted); handlers
 * decrypt it at dispatch time. Provider API tokens are re-resolved from
 * service_providers on every run.
 */

import { query } from "../lib/database.js";
import { config } from "../config/index.js";
import { decryptSecret } from "../lib/crypto.js";
import { normalizeProviderToken } from "../lib/providerTokens.js";
import { logActivity } from "./activityLogger.js";
import { linodeService, type CreateLinodeRequest } from "./linodeService.js";
import {
  claimReservedIpForCreate,
  linkReservedIpToVps,
  releaseReservedIpClaim,
} from "./reservedIpService.js";
import { EnhanceApiError, EnhanceService } from "./enhanceService.js";
import { EnhanceOnboardingService } from "./enhanceOnboardingService.js";
import {
  resolveUserEmailAndName,
  sendEnhanceCredentialsEmail,
  sendHostingTrialStartedEmail,
  sendHostingWelcomeEmail,
} from "./emailService.js";
import type { ProvisioningJob } from "./provisioningQueueService.js";

/** Thrown when post-provision initial billing fails and the provider resource
 * was rolled back. The VPS create route maps this to 402 INITIAL_BILLING_FAILED. */
export class ProvisioningBillingError extends Error {
  hourlyRate: number;

  constructor(message: string, hourlyRate: number) {
    super(message);
    this.name = "ProvisioningBillingError";
    this.hourlyRate = hourlyRate;
  }
}

const isNotFoundError = (err: any): boolean =>
  err?.status === 404 || err?.statusCode === 404;

const isOpenclawPlan = (planName: string | null | undefined): boolean =>
  /openclaw/i.test(String(planName ?? ""));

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

const createHttpError = (message: string, statusCode: number, responseBody?: any) =>
  Object.assign(new Error(message), { statusCode, responseBody });

/** Record the local resource id on the job row so a later retry is idempotent. */
async function setJobTarget(
  jobId: string,
  targetId: string,
  payloadPatch: Record<string, any> = {},
): Promise<void> {
  await query(
    `UPDATE provisioning_jobs
     SET target_id = $2,
         payload = payload || $3::jsonb,
         updated_at = NOW()
     WHERE id = $1`,
    [jobId, targetId, JSON.stringify(payloadPatch)],
  );
}

// ---------------------------------------------------------------------------
// Linode handlers
// ---------------------------------------------------------------------------

interface ClaimedReservedIpRef {
  id: string;
  address: string;
  region: string;
}

/**
 * Work out the reserved-IP state for a create job. The route claims the IP
 * before enqueueing; a background retry may find that hold released (claim
 * released on failure) or already linked to the target VPS (billing rollback
 * happened after link). Returns the address to pass as ipv4, or null.
 */
async function resolveReservedIpForCreate(params: {
  organizationId: string;
  claimRef: ClaimedReservedIpRef;
  vpsInstanceId: string | null;
}): Promise<ClaimedReservedIpRef | null> {
  const { organizationId, claimRef, vpsInstanceId } = params;
  const rowResult = await query(
    `SELECT id, address, region, status, vps_instance_id
     FROM reserved_ips
     WHERE id = $1 AND organization_id = $2`,
    [claimRef.id, organizationId],
  );
  const row = rowResult.rows[0];
  if (!row) {
    // The reservation vanished between attempts — treat as unrecoverable for
    // this job; the admin can edit the request and retry.
    throw createHttpError("Reserved IP no longer exists", 409, {
      code: "RESERVED_IP_GONE",
    });
  }

  if (row.vps_instance_id && vpsInstanceId && String(row.vps_instance_id) === String(vpsInstanceId)) {
    // Already linked to this VPS (a previous attempt linked it before a later
    // step failed) — reuse the address without re-claiming.
    return { id: String(row.id), address: String(row.address), region: String(row.region) };
  }

  if (row.status === "claiming" && !row.vps_instance_id) {
    // Hold placed by the enqueueing request is still valid.
    return { id: String(row.id), address: String(row.address), region: String(row.region) };
  }

  // Hold was released after a failed attempt — claim again (validates region,
  // availability, and provider-side existence).
  return claimReservedIpForCreate({
    organizationId,
    reservedIpId: claimRef.id,
    region: claimRef.region,
  });
}

async function handleLinodeCreate(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const organizationId = job.organization_id;
  const label = String(payload.label ?? "");
  const userId = payload.userId ?? null;
  const hourlyRate = Number(payload.hourlyRate) || 0;

  // Idempotency: a previous attempt may have completed the provider call and
  // row insert before crashing. If the row is live, there is nothing to redo.
  let existingRow: any = null;
  if (job.target_id || payload.vpsInstanceId) {
    const existingResult = await query(
      `SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2`,
      [String(job.target_id || payload.vpsInstanceId), organizationId],
    );
    existingRow = existingResult.rows[0] ?? null;
    if (
      existingRow &&
      existingRow.provider_instance_id &&
      existingRow.status !== "failed"
    ) {
      return {
        alreadyProvisioned: true,
        instance: existingRow,
        billingSuccess: true,
        hourlyRate,
      };
    }
  }

  const configuration = (existingRow?.configuration ?? payload.configuration) as Record<string, any>;
  if (!configuration || typeof configuration !== "object") {
    throw new Error("Provisioning job payload is missing the VPS configuration");
  }

  const providerId = String(payload.providerId ?? existingRow?.provider_id ?? "");
  const providerResult = await query(
    "SELECT id, name, type, api_key_encrypted, active FROM service_providers WHERE id = $1",
    [providerId],
  );
  const providerDetails = providerResult.rows[0];
  if (!providerDetails) {
    throw new Error("Provider not found");
  }
  const providerApiToken = await normalizeProviderToken(
    providerDetails.id,
    providerDetails.api_key_encrypted,
  );

  const rootPassword = decryptSecret(String(configuration?.auth?.password_enc ?? ""));
  const linodeCreatePayload: CreateLinodeRequest = {
    type: String(configuration.type),
    region: String(configuration.region),
    image: String(configuration.provider_template_id || configuration.image),
    label,
    root_pass: rootPassword,
    backups_enabled: Boolean(configuration.backups),
    private_ip: Boolean(configuration.privateIP),
    tags: [config.VPS_TAG],
    group: config.VPS_TAG,
  };

  const sshPublicKeys = Array.isArray(configuration.ssh_public_keys)
    ? configuration.ssh_public_keys.filter((key: any) => typeof key === "string" && key.trim().length > 0)
    : [];
  if (sshPublicKeys.length > 0) {
    linodeCreatePayload.authorized_keys = sshPublicKeys;
  }

  if (configuration.stackscriptId !== undefined && configuration.stackscriptId !== null) {
    const stackscriptIdNumber = Number(configuration.stackscriptId);
    if (!Number.isNaN(stackscriptIdNumber)) {
      linodeCreatePayload.stackscript_id = stackscriptIdNumber;
    }
  }
  if (
    configuration.stackscriptData &&
    typeof configuration.stackscriptData === "object" &&
    !Array.isArray(configuration.stackscriptData)
  ) {
    linodeCreatePayload.stackscript_data = configuration.stackscriptData as Record<string, any>;
  }

  let claimedReservedIp: ClaimedReservedIpRef | null = null;
  if (payload.claimedReservedIp?.id) {
    claimedReservedIp = await resolveReservedIpForCreate({
      organizationId,
      claimRef: payload.claimedReservedIp,
      vpsInstanceId: existingRow ? String(existingRow.id) : null,
    });
    if (claimedReservedIp) {
      linodeCreatePayload.ipv4 = [claimedReservedIp.address];
    }
  }

  let created: any;
  try {
    created = await linodeService.createLinodeInstance(
      linodeCreatePayload,
      providerApiToken || undefined,
    );
  } catch (createErr) {
    if (claimedReservedIp) {
      try {
        await releaseReservedIpClaim(claimedReservedIp.id);
      } catch (releaseErr) {
        console.warn("Failed to release reserved IP claim after create failure", releaseErr);
      }
    }
    throw createErr;
  }

  const providerInstanceId = String(created.id);

  if (claimedReservedIp) {
    const assigned = Array.isArray(created.ipv4) ? created.ipv4.map((a: any) => String(a)) : [];
    if (!assigned.includes(claimedReservedIp.address)) {
      try {
        await linodeService.deleteLinodeInstance(Number(created.id));
      } catch (cleanupErr) {
        console.error("Failed to delete Linode after reserved IP mismatch", {
          providerInstanceId: created.id,
          reserved: claimedReservedIp.address,
          assigned,
          cleanupErr,
        });
      }
      try {
        await releaseReservedIpClaim(claimedReservedIp.id);
      } catch (releaseErr) {
        console.warn("Failed to release reserved IP claim after mismatch", releaseErr);
      }
      throw Object.assign(
        new Error(
          "Provider did not assign the selected reserved IP. No VPS was created. Try again or contact support.",
        ),
        {
          code: "RESERVED_IP_NOT_APPLIED",
          status: 502,
          reserved: claimedReservedIp.address,
          assigned,
        },
      );
    }
  }

  const ip =
    claimedReservedIp?.address ||
    (Array.isArray(created.ipv4) && created.ipv4.length > 0 ? created.ipv4[0] : null);
  const status = created.status || "provisioning";

  let instance: any;
  if (existingRow) {
    // Retry after a billing rollback: the old provider resource was destroyed,
    // so point the existing row at the freshly created one and reopen it.
    const updateResult = await query(
      `UPDATE vps_instances
       SET provider_instance_id = $2,
           status = $3,
           ip_address = $4,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [existingRow.id, providerInstanceId, status, ip],
    );
    instance = updateResult.rows[0];
  } else {
    const insertResult = await query(
      `INSERT INTO vps_instances (organization_id, plan_id, provider_id, provider_type, provider_instance_id, label, status, ip_address, configuration, backup_frequency, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        organizationId,
        payload.planId,
        providerId,
        "linode",
        providerInstanceId,
        label,
        status,
        ip,
        configuration,
        configuration.backup_frequency ?? "none",
        userId,
      ],
    );
    instance = insertResult.rows[0];
    await setJobTarget(job.id, String(instance.id), { vpsInstanceId: String(instance.id) });
  }

  if (claimedReservedIp) {
    await linkReservedIpToVps({
      organizationId,
      reservedIpId: claimedReservedIp.id,
      vpsInstanceId: String(instance.id),
      userId: String(userId ?? ""),
      address: claimedReservedIp.address,
      vpsLabel: label,
    });
  }

  // Custom rDNS setup stays fire-and-forget (unchanged from the inline flow).
  setImmediate(async () => {
    try {
      let baseDomain = config.RDNS_BASE_DOMAIN;
      try {
        const cfgRes = await query(
          "SELECT rdns_base_domain FROM networking_config ORDER BY updated_at DESC LIMIT 1",
        );
        const row = cfgRes.rows?.[0];
        if (row && typeof row.rdns_base_domain === "string" && row.rdns_base_domain.trim().length > 0) {
          baseDomain = String(row.rdns_base_domain).trim();
        }
      } catch (cfgErr: any) {
        const msg = (cfgErr?.message || "").toLowerCase();
        if (msg.includes("relation") && msg.includes("does not exist")) {
          console.warn("networking_config table not found; using default rDNS base domain");
        } else {
          console.warn("Failed to read networking rDNS config; using default base domain:", cfgErr);
        }
      }

      await linodeService.setupCustomRDNSAsync(Number(providerInstanceId), label, baseDomain);
    } catch (rdnsErr) {
      console.warn(
        "Background rDNS setup failed for VPS %s (%s):",
        label,
        providerInstanceId,
        rdnsErr,
      );
    }
  });

  // Post-provision charge is the authoritative gate: if it fails, destroy the
  // provider resource and mark the local row failed — never leave a free VPS.
  const { BillingService } = await import("./billingService.js");
  let billingSuccess = false;
  try {
    billingSuccess = await BillingService.billVPSCreation(
      String(instance.id),
      organizationId,
      hourlyRate,
      label,
      {
        couponCode: payload.couponCode ?? null,
        taxCountry: payload.taxCountry ?? null,
        taxRegion: payload.taxRegion ?? null,
        userId,
      },
    );
  } catch (billingErr) {
    console.error("Error processing VPS creation billing:", billingErr);
    billingSuccess = false;
  }

  if (!billingSuccess) {
    console.warn(
      `VPS billing failed for ${label} (${instance.id}) — rolling back provider resource`,
    );
    try {
      const pid = Number(providerInstanceId);
      if (Number.isFinite(pid)) {
        await linodeService.deleteLinodeInstance(pid);
      }
    } catch (destroyErr) {
      console.error(
        `CRITICAL: Failed to destroy Linode ${providerInstanceId} after billing failure for VPS ${instance.id}:`,
        destroyErr,
      );
    }
    try {
      await query(
        `UPDATE vps_instances SET status = 'failed', updated_at = NOW() WHERE id = $1`,
        [instance.id],
      );
    } catch (markErr) {
      console.error(`Failed to mark VPS ${instance.id} as failed after billing rollback:`, markErr);
    }
    try {
      await logActivity({
        userId,
        organizationId,
        eventType: "vps.create",
        entityType: "vps",
        entityId: String(instance.id),
        message: `VPS '${label}' rolled back — initial billing failed`,
        status: "error",
        metadata: {
          label,
          hourlyRate,
          reason: "initial_billing_failed",
          provider_instance_id: providerInstanceId,
        },
      });
    } catch {
      // activity logging must never fail provisioning
    }
    throw new ProvisioningBillingError(
      "Insufficient wallet balance to fund the first billing hour. The VPS was not kept.",
      hourlyRate,
    );
  }

  try {
    await logActivity({
      userId,
      organizationId,
      eventType: "vps.create",
      entityType: "vps",
      entityId: String(instance.id),
      message: `Created VPS '${label}' on ${providerDetails.name} (${providerInstanceId})`,
      status: "success",
      metadata: {
        label,
        type: configuration.type,
        region: configuration.region,
        image: payload.requestedImage ?? configuration.provider_template_id ?? configuration.image,
        hourlyRate,
        provider_type: "linode",
        provider_name: providerDetails.name,
      },
    });
  } catch (logErr) {
    console.warn("Failed to log vps.create activity:", logErr);
  }

  return { instance, billingSuccess: true, hourlyRate, providerInstanceId };
}

async function handleLinodeTerminate(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const vpsInstanceId = String(payload.vpsInstanceId ?? job.target_id ?? "");
  const providerInstanceId = Number(payload.providerInstanceId);
  const userId = payload.userId ?? null;

  const rowResult = await query(
    `SELECT id, organization_id, label, status FROM vps_instances WHERE id = $1 AND organization_id = $2`,
    [vpsInstanceId, job.organization_id],
  );
  const row = rowResult.rows[0];
  if (!row) {
    throw new Error("VPS instance not found");
  }
  if (row.status === "deleted") {
    return { alreadyDeleted: true };
  }

  if (Number.isFinite(providerInstanceId)) {
    try {
      await linodeService.deleteLinodeInstance(providerInstanceId);
    } catch (err: any) {
      // Already gone at the provider — the goal state is reached.
      if (!isNotFoundError(err)) {
        throw err;
      }
    }
  }

  // Clear reserved-IP link only after provider delete succeeds so a failed
  // delete does not leave the IP marked available while still attached.
  try {
    const { clearAssignmentsForVps } = await import("./reservedIpService.js");
    await clearAssignmentsForVps(vpsInstanceId, userId);
  } catch (clearIpErr) {
    console.warn(`Failed to clear reserved IP link for VPS ${vpsInstanceId}:`, clearIpErr);
  }

  // Soft-delete: Linode is gone; keep the row as the audit log.
  await query(
    "UPDATE vps_instances SET status = 'deleted', deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND status <> 'deleted'",
    [vpsInstanceId],
  );

  try {
    await logActivity({
      userId,
      organizationId: row.organization_id,
      eventType: "vps.delete",
      entityType: "vps",
      entityId: vpsInstanceId,
      message: `Deleted VPS '${row.label}'`,
      status: "success",
      metadata: {
        provider_type: "linode",
        provider_instance_id: Number.isFinite(providerInstanceId) ? providerInstanceId : null,
      },
    });
  } catch (logErr) {
    console.warn("Failed to log vps.delete activity:", logErr);
  }

  return { deleted: true };
}

/** Provider-side shutdown for a wallet-depleted suspension. The local status
 * flip stays in billingService (inside the billing transaction); this job is
 * the durable, retryable record of the provider call. */
async function handleLinodeSuspend(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const providerInstanceId = Number(payload.providerInstanceId);
  if (!Number.isFinite(providerInstanceId)) {
    return { skipped: true, reason: "no provider instance id" };
  }
  try {
    await linodeService.shutdownLinodeInstance(providerInstanceId);
  } catch (err: any) {
    if (!isNotFoundError(err)) {
      throw err;
    }
  }
  return { suspended: true };
}

/** Boot a wallet-depleted VPS after the org funds its wallet. */
async function handleLinodeUnsuspend(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const vpsInstanceId = String(payload.vpsInstanceId ?? job.target_id ?? "");
  const providerInstanceId = Number(payload.providerInstanceId);
  if (!Number.isFinite(providerInstanceId)) {
    return { skipped: true, reason: "no provider instance id" };
  }

  await linodeService.bootLinodeInstance(providerInstanceId);

  await query(
    `UPDATE vps_instances
     SET status = 'running',
         suspended_reason = NULL,
         suspended_at = NULL,
         updated_at = now()
     WHERE id = $1`,
    [vpsInstanceId],
  );

  try {
    await logActivity({
      userId: null,
      organizationId: job.organization_id,
      eventType: "vps.resumed",
      entityType: "vps",
      entityId: vpsInstanceId,
      message: `VPS "${payload.label ?? vpsInstanceId}" resumed after wallet top-up`,
      status: "success",
      metadata: {
        reason: "wallet_funded",
        balance_at_resume: payload.balanceAtResume ?? null,
        remaining_after_resume: payload.remainingAfterResume ?? null,
      },
    });
  } catch (logErr) {
    console.warn("Failed to log vps.resumed activity:", logErr);
  }

  return { resumed: true };
}

// ---------------------------------------------------------------------------
// Enhance handlers
// ---------------------------------------------------------------------------

async function loadHostingSubscription(job: ProvisioningJob, subscriptionId: string) {
  const result = await query(
    `SELECT hs.*, org.enhance_customer_id AS enhance_customer_org_id
     FROM hosting_subscriptions hs
     JOIN organizations org ON org.id = hs.organization_id
     WHERE hs.id = $1 AND hs.organization_id = $2`,
    [subscriptionId, job.organization_id],
  );
  return result.rows[0] ?? null;
}

async function mergeSubscriptionSettings(subscriptionId: string, patch: Record<string, any>) {
  await query(
    `UPDATE hosting_subscriptions
     SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb,
         updated_at = now()
     WHERE id = $1`,
    [subscriptionId, JSON.stringify(patch)],
  );
}

/**
 * Enhance purchase provisioning: onboarding → subscription → website → local
 * activation → invoice/emails. Ported from POST /api/hosting/purchase; the
 * route charges the wallet first, then drains this job inline. Remote ids are
 * merged into hosting_subscriptions.settings as they are created so the
 * route's failure cleanup (and any later retry) can see how far we got.
 */
async function handleEnhanceCreate(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const organizationId = job.organization_id;
  const subscriptionId = String(payload.subscriptionId ?? job.target_id ?? "");
  const billingCycleId: string | null = payload.billingCycleId ?? null;
  const planId = String(payload.planId ?? "");
  const resolvedDomain = String(payload.domain ?? "").toLowerCase();
  const regionId: string | undefined = payload.regionId || undefined;
  const userId = String(payload.userId ?? "");
  const isTrial = payload.isTrial === true;
  const isStaging = payload.isStaging === true;
  const stagingLabelFromPayload = typeof payload.stagingLabel === "string"
    ? payload.stagingLabel.trim().toLowerCase()
    : "";

  const subscription = await loadHostingSubscription(job, subscriptionId);
  if (!subscription) {
    throw new Error("Hosting subscription not found");
  }

  // Idempotent fast-path: a previous attempt already activated the service.
  if (subscription.status === "active" && subscription.enhance_website_id) {
    return {
      alreadyProvisioned: true,
      enhanceSubscriptionId: subscription.enhance_subscription_id,
      websiteId: subscription.enhance_website_id,
      primaryIp: subscription.primary_ip ?? null,
      credentialsCreated: false,
      credentialsEmailed: false,
      ownerAssigned: true,
      ownerAssignmentWarning: null,
      invoiceId: null,
    };
  }

  // A refunded initial cycle means the purchase was rolled back — retrying
  // would provision free hosting. The customer must purchase again.
  if (!isTrial && billingCycleId) {
    const cycleResult = await query(
      `SELECT status FROM hosting_billing_cycles WHERE id = $1`,
      [billingCycleId],
    );
    const cycleStatus = cycleResult.rows[0]?.status;
    if (cycleStatus === "cancelled" || cycleStatus === "refunded") {
      throw new Error(
        "Initial billing cycle was refunded when the purchase failed — retry is disabled. Create a new hosting purchase instead.",
      );
    }
  }

  const planResult = await query(
    `SELECT id, name, price_monthly, enhance_plan_id, features FROM hosting_plans WHERE id = $1`,
    [planId],
  );
  const plan = planResult.rows[0];
  if (!plan) {
    throw new Error("Hosting plan not found");
  }

  let onboardingResult;
  try {
    onboardingResult = await EnhanceOnboardingService.ensureEnhanceCustomerForPurchase({
      organizationId,
      purchaserUserId: userId,
    });

    if (onboardingResult.purchaserMemberId) {
      await query(
        `UPDATE organizations SET enhance_member_id = $1 WHERE id = $2`,
        [onboardingResult.purchaserMemberId, organizationId],
      );
    }
  } catch (onboardingError: any) {
    throw new Error(`Failed to prepare hosting account: ${onboardingError?.message || "unknown error"}`);
  }
  const enhanceCustomerOrgId = onboardingResult.enhanceCustomerId;
  await mergeSubscriptionSettings(subscriptionId, { enhance_customer_id: enhanceCustomerOrgId });

  const enhancePlanId = Number(plan.enhance_plan_id);
  if (!Number.isInteger(enhancePlanId) || enhancePlanId <= 0) {
    throw new Error("Hosting plan is not synced to a valid Enhance plan");
  }

  const planFeatures = plan.features
    ? typeof plan.features === "string"
      ? JSON.parse(plan.features)
      : plan.features
    : {};
  const allowedServerGroupIds: string[] = Array.isArray(planFeatures.serverGroupIds)
    ? planFeatures.serverGroupIds.map((id: unknown) => String(id))
    : [];

  if (regionId && !allowedServerGroupIds.includes(regionId)) {
    throw createHttpError("The selected region is not available for this plan", 400);
  }

  const effectiveServerGroupId = regionId || config.ENHANCE_DEFAULT_SERVER_GROUP_ID || undefined;

  // Enhance only accepts serverGroupId on website creation when the plan
  // allows group selection (Plan.allowServerGroupSelection); otherwise it
  // rejects the request with 403 not_allowed/plan and placement follows the
  // plan's own defaults (defaultServerGroupId → serverGroupIds → generic).
  const planAllowsServerGroupSelection = planFeatures.allowServerGroupSelection === true;
  let sentServerGroupId = planAllowsServerGroupSelection ? effectiveServerGroupId : undefined;

  let enhanceSubscription;
  let createdRemoteSubscription = false;
  try {
    enhanceSubscription = await EnhanceService.createCustomerSubscription(
      config.ENHANCE_MASTER_ORG_ID,
      enhanceCustomerOrgId,
      { planId: enhancePlanId },
    );
    createdRemoteSubscription = true;
  } catch (subError: any) {
    const subscriptionAlreadyExists =
      subError instanceof EnhanceApiError &&
      subError.statusCode === 409 &&
      subError.responseBody?.detail === "subscription";

    if (!subscriptionAlreadyExists) {
      throw new Error(`Failed to create hosting subscription: ${subError?.message || "unknown error"}`);
    }

    const existingSubscriptions = extractCollection<any>(
      await EnhanceService.getCustomerSubscriptions(config.ENHANCE_MASTER_ORG_ID, enhanceCustomerOrgId),
    );
    const matchedSubscription = existingSubscriptions.find(
      (item) => Number(item?.planId) === enhancePlanId,
    );

    if (!matchedSubscription?.id) {
      throw new Error(
        "Failed to create hosting subscription: Enhance reported an existing subscription, but no matching plan subscription could be found",
      );
    }

    if (matchedSubscription.status === "deleted") {
      console.info(`Found soft-deleted subscription ${matchedSubscription.id} — force-deleting before re-creation`);
      try {
        await EnhanceService.deleteSubscription(config.ENHANCE_MASTER_ORG_ID, String(matchedSubscription.id), { force: true });
      } catch (forceErr) {
        console.warn(
          "Master-org force-delete of deleted subscription failed, trying customer org:",
          forceErr instanceof Error ? forceErr.message : forceErr,
        );
        await EnhanceService.deleteSubscription(enhanceCustomerOrgId, String(matchedSubscription.id), { force: true });
      }
      enhanceSubscription = await EnhanceService.createCustomerSubscription(
        config.ENHANCE_MASTER_ORG_ID,
        enhanceCustomerOrgId,
        { planId: enhancePlanId },
      );
      createdRemoteSubscription = true;
    } else {
      enhanceSubscription = matchedSubscription;
    }
  }
  const enhanceSubscriptionId = Number(enhanceSubscription.id);
  if (!Number.isInteger(enhanceSubscriptionId) || enhanceSubscriptionId <= 0) {
    throw new Error("Enhance subscription creation returned an invalid subscription id");
  }
  await mergeSubscriptionSettings(subscriptionId, {
    enhance_subscription_id: String(enhanceSubscription.id),
    created_remote_subscription: createdRemoteSubscription,
  });

  // Domain availability — clean up stale deleted-site entries before creating.
  try {
    const domainCheck = await EnhanceService.checkDomain(enhanceCustomerOrgId, resolvedDomain);
    if (domainCheck.status === "inUseDeletedSite") {
      console.info(`Domain ${resolvedDomain} is in use by a deleted site — attempting force cleanup`);
      const allWebsites = extractCollection<any>(await EnhanceService.getWebsites(enhanceCustomerOrgId));
      const deletedSite = allWebsites.find(
        (w: any) => w.domain === resolvedDomain && w.status === "deleted",
      );
      if (deletedSite?.id) {
        try {
          await EnhanceService.deleteWebsite(config.ENHANCE_MASTER_ORG_ID, deletedSite.id, { force: true });
        } catch (forceErr) {
          console.warn(
            "Master-org force delete failed, trying customer org:",
            forceErr instanceof Error ? forceErr.message : forceErr,
          );
          await EnhanceService.deleteWebsite(enhanceCustomerOrgId, deletedSite.id, { force: true });
        }
      }
    } else if (domainCheck.status === "inUseCurrentOrg" || domainCheck.status === "inUseAnotherOrg") {
      throw createHttpError(`The domain "${resolvedDomain}" is already in use by another hosting plan`, 400);
    } else if (domainCheck.status === "prohibited" && !isStaging) {
      // Staging domains live under the platform staging suffix, which the
      // domain check reports as "prohibited" (it is not a customer-ownable
      // domain). Enhance validates the staging suffix itself at website
      // creation, so only hard-fail for customer-supplied domains.
      throw createHttpError(`The domain "${resolvedDomain}" is not available for hosting`, 400);
    }
  } catch (checkErr: any) {
    if (checkErr.statusCode === 400 || checkErr.statusCode === 403) throw checkErr;
    console.warn(
      "Domain availability check failed (proceeding anyway):",
      checkErr instanceof Error ? checkErr.message : checkErr,
    );
  }

  // Enhance appends the org staging suffix when kind=staging. Send only the
  // single DNS label so we do not get label.suffix.suffix.
  let enhanceCreateDomain = resolvedDomain;
  if (isStaging) {
    if (stagingLabelFromPayload) {
      enhanceCreateDomain = stagingLabelFromPayload;
    } else {
      const stagingSuffix = await EnhanceService.getStagingDomain(config.ENHANCE_MASTER_ORG_ID)
        .catch(() => null);
      const normalizedSuffix = stagingSuffix ? stagingSuffix.toLowerCase() : "";
      if (normalizedSuffix && resolvedDomain.endsWith(`.${normalizedSuffix}`)) {
        enhanceCreateDomain = resolvedDomain.slice(0, -`.${normalizedSuffix}`.length);
      }
    }
  }

  const websitePayload: Record<string, any> = {
    subscriptionId: enhanceSubscriptionId,
    domain: enhanceCreateDomain,
  };
  if (sentServerGroupId) {
    websitePayload.serverGroupId = sentServerGroupId;
  }

  let websiteResult;
  try {
    websiteResult = await EnhanceService.createWebsite(
      enhanceCustomerOrgId,
      websitePayload,
      isStaging ? { kind: "staging" } : undefined,
    );
  } catch (websiteError: any) {
    const invalidDomainError =
      websiteError instanceof EnhanceApiError &&
      websiteError.statusCode === 403 &&
      websiteError.responseBody?.detail === "domain";

    if (invalidDomainError) {
      throw createHttpError(
        websiteError.responseBody?.message || "Unable to create website for the requested domain",
        400,
        websiteError.responseBody,
      );
    }

    // Enhance rejects serverGroupId with 403 not_allowed/plan when the plan
    // does not allow group selection (e.g. a stale local feature snapshot or
    // an env-default group the plan does not permit). Retry once without the
    // group so Enhance places the website via its own defaults.
    const serverGroupNotAllowedError =
      websiteError instanceof EnhanceApiError &&
      websiteError.statusCode === 403 &&
      websiteError.responseBody?.code === "not_allowed" &&
      websiteError.responseBody?.detail === "plan" &&
      typeof websitePayload.serverGroupId === "string";

    if (!serverGroupNotAllowedError) {
      throw new Error(`Failed to create website: ${websiteError?.message || "unknown error"}`);
    }

    console.warn(
      `[provisioning] Enhance rejected server group ${websitePayload.serverGroupId} for plan ${enhancePlanId} (selection not allowed); retrying website creation without a server group`,
    );
    delete websitePayload.serverGroupId;
    sentServerGroupId = undefined;
    try {
      websiteResult = await EnhanceService.createWebsite(
        enhanceCustomerOrgId,
        websitePayload,
        isStaging ? { kind: "staging" } : undefined,
      );
    } catch (retryError: any) {
      throw new Error(`Failed to create website: ${retryError?.message || "unknown error"}`);
    }
  }

  // What we record locally: the group Enhance was actually told to use, or the
  // only group the plan can place into (deterministic even when Enhance
  // applies its own placement defaults).
  const recordedServerGroupId =
    sentServerGroupId ?? (allowedServerGroupIds.length === 1 ? allowedServerGroupIds[0] : null);
  const websiteId = websiteResult.id;
  await mergeSubscriptionSettings(subscriptionId, {
    enhance_website_id: websiteId,
    ...(isStaging ? { website_kind: "staging" } : {}),
  });

  let enhanceWebsite;
  try {
    enhanceWebsite = await EnhanceService.getWebsite(enhanceCustomerOrgId, websiteId);
  } catch (websiteError: any) {
    console.error("Failed to fetch website details (non-fatal):", websiteError);
    enhanceWebsite = { id: websiteId, serverIps: [] };
  }

  const serverIps = Array.isArray(enhanceWebsite?.serverIps) ? enhanceWebsite.serverIps : [];
  const primaryIp =
    serverIps.find((ip: any) => ip.isPrimary)?.ip || serverIps[0]?.ip || null;

  await query(
    `UPDATE hosting_subscriptions
     SET enhance_subscription_id = $1,
         enhance_website_id = $2,
         primary_ip = $3,
         status = 'active',
         server_group_id = $4,
         settings = COALESCE(settings, '{}'::jsonb) || $5::jsonb,
         updated_at = now()
     WHERE id = $6`,
    [
      enhanceSubscription.id,
      enhanceWebsite.id,
      primaryIp,
      recordedServerGroupId,
      JSON.stringify({ primary_ip: primaryIp }),
      subscriptionId,
    ],
  );

  if (isOpenclawPlan(plan.name)) {
    // Fire-and-forget: the Enhance app install is slow and must not block the
    // purchase response. useOpenclawInstalled polls for install status on the
    // Apps tab, so the UI reflects "installing" -> "installed" on its own.
    void EnhanceService.createWebsiteApp(enhanceCustomerOrgId, websiteId, {
      app: "openclaw",
    }).catch((openclawError: any) => {
      console.error(
        `[provisioning] OpenClaw auto-install failed for ${subscriptionId}:`,
        openclawError?.message || openclawError,
      );
    });
  }

  let invoiceId: string | null = null;
  if (billingCycleId) {
    try {
      const { HostingBillingService } = await import("./hostingBillingService.js");
      invoiceId = await HostingBillingService.ensureInvoiceForCycle(billingCycleId, userId);
    } catch (invoiceError) {
      console.error("Failed to create hosting purchase invoice (non-fatal):", invoiceError);
    }
  }

  await logActivity({
    userId,
    organizationId,
    eventType: "hosting.purchase.completed",
    entityType: "hosting_subscription",
    entityId: subscriptionId,
    message: isTrial
      ? `Started hosting trial ${plan.name} for ${resolvedDomain}`
      : `Purchased hosting plan ${plan.name} for ${resolvedDomain}`,
    status: "success",
    metadata: {
      plan_id: planId,
      domain: resolvedDomain,
      enhance_subscription_id: enhanceSubscription.id,
      hosting_billing_cycle_id: billingCycleId,
      invoice_id: invoiceId,
      server_group_id: recordedServerGroupId,
      is_trial: isTrial,
    },
  });

  if (onboardingResult.ownerAssigned === false) {
    const warnMsg = onboardingResult.ownerAssignmentError
      ? `Enhance owner assignment failed: ${onboardingResult.ownerAssignmentError}`
      : "Enhance owner assignment did not succeed for an unknown reason";
    console.warn(`[provisioning] ${warnMsg}`, {
      organizationId,
      subscriptionId,
      enhanceCustomerId: onboardingResult.enhanceCustomerId,
      enhanceMemberId: onboardingResult.purchaserMemberId,
      warning: onboardingResult.ownerAssignmentWarning,
    });

    await logActivity({
      userId,
      organizationId,
      eventType: "hosting.purchase.owner_warning",
      entityType: "hosting_subscription",
      entityId: subscriptionId,
      message: `Hosting purchase completed but the Enhance panel Owner role could not be assigned for ${resolvedDomain}`,
      status: "warning",
      metadata: {
        enhance_customer_id: onboardingResult.enhanceCustomerId,
        enhance_member_id: onboardingResult.purchaserMemberId,
        owner_assignment_error: onboardingResult.ownerAssignmentError,
        owner_assignment_warning: onboardingResult.ownerAssignmentWarning,
      },
    });
  }

  let credentialsEmailed = false;
  if (onboardingResult.credentialsEmail) {
    try {
      await sendEnhanceCredentialsEmail({
        to: onboardingResult.credentialsEmail.recipient,
        displayName: onboardingResult.credentialsEmail.displayName,
        firstName: onboardingResult.credentialsEmail.firstName,
        organizationName: onboardingResult.credentialsEmail.organizationName,
        password: onboardingResult.credentialsEmail.password,
      });
      credentialsEmailed = true;
    } catch (emailError) {
      console.error("Failed to send Enhance credentials email:", emailError);
    }
  }

  try {
    const userInfo = await resolveUserEmailAndName(userId);
    if (userInfo) {
      if (isTrial) {
        const trialEndsAt = subscription.trial_ends_at
          ? new Date(subscription.trial_ends_at).toLocaleDateString()
          : "";
        await sendHostingTrialStartedEmail({
          to: userInfo.email,
          displayName: userInfo.displayName,
          domain: resolvedDomain,
          planName: plan.name,
          trialEndsAt,
          priceMonthly: Number.parseFloat(String(plan.price_monthly)) || 0,
          primaryIp,
          panelUrl: config.ENHANCE_API_URL,
        });
      } else {
        await sendHostingWelcomeEmail({
          to: userInfo.email,
          displayName: userInfo.displayName,
          domain: resolvedDomain,
          planName: plan.name,
          primaryIp,
          panelUrl: config.ENHANCE_API_URL,
        });
      }
    }
  } catch (emailError) {
    console.error("Failed to send hosting purchase email:", emailError);
  }

  return {
    enhanceSubscriptionId: String(enhanceSubscription.id),
    websiteId,
    primaryIp,
    effectiveServerGroupId: recordedServerGroupId,
    credentialsCreated: onboardingResult.credentialsCreated,
    credentialsEmailed,
    ownerAssigned: onboardingResult.ownerAssigned,
    ownerAssignmentWarning: onboardingResult.ownerAssignmentWarning,
    invoiceId,
  };
}

/** Enhance cancellation: delete website + subscription remotely, then mark the
 * local row cancelled. Refund/email stay in the route (panel-side concerns). */
async function handleEnhanceTerminate(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const subscriptionId = String(payload.subscriptionId ?? job.target_id ?? "");

  const sub = await loadHostingSubscription(job, subscriptionId);
  if (!sub) {
    throw new Error("Hosting subscription not found");
  }
  if (sub.status === "cancelled" && !sub.enhance_website_id && !sub.enhance_subscription_id) {
    return { alreadyCancelled: true };
  }

  const enhanceCustomerOrgId = sub.enhance_customer_org_id;

  if (sub.enhance_website_id) {
    try {
      try {
        await EnhanceService.deleteWebsite(enhanceCustomerOrgId, sub.enhance_website_id);
      } catch (firstErr: any) {
        if (isNotFoundError(firstErr)) {
          // Already gone — nothing to delete.
        } else {
          console.warn(
            "Soft-delete via customer org failed, trying master org:",
            firstErr instanceof Error ? firstErr.message : firstErr,
          );
          try {
            await EnhanceService.deleteWebsite(config.ENHANCE_MASTER_ORG_ID, sub.enhance_website_id);
          } catch (masterErr: any) {
            if (!isNotFoundError(masterErr)) {
              throw masterErr;
            }
          }
        }
      }
    } catch (enhanceErr: any) {
      throw Object.assign(
        enhanceErr instanceof Error ? enhanceErr : new Error(String(enhanceErr)),
        { failedStep: "delete_website" },
      );
    }
    await query(
      `UPDATE hosting_subscriptions SET enhance_website_id = NULL, updated_at = now() WHERE id = $1`,
      [subscriptionId],
    );
  }

  if (sub.enhance_subscription_id) {
    try {
      try {
        await EnhanceService.deleteSubscription(enhanceCustomerOrgId, sub.enhance_subscription_id);
      } catch (firstErr: any) {
        if (isNotFoundError(firstErr)) {
          // Already gone.
        } else {
          console.warn(
            "Soft-delete subscription via customer org failed, trying master org:",
            firstErr instanceof Error ? firstErr.message : firstErr,
          );
          try {
            await EnhanceService.deleteSubscription(config.ENHANCE_MASTER_ORG_ID, sub.enhance_subscription_id);
          } catch (masterErr: any) {
            if (!isNotFoundError(masterErr)) {
              throw masterErr;
            }
          }
        }
      }
    } catch (enhanceErr: any) {
      throw Object.assign(
        enhanceErr instanceof Error ? enhanceErr : new Error(String(enhanceErr)),
        { failedStep: "delete_subscription" },
      );
    }
    await query(
      `UPDATE hosting_subscriptions SET enhance_subscription_id = NULL, updated_at = now() WHERE id = $1`,
      [subscriptionId],
    );
  }

  await query(
    `UPDATE hosting_subscriptions
     SET status = 'cancelled', cancelled_at = now(), updated_at = now()
     WHERE id = $1`,
    [subscriptionId],
  );

  return { cancelled: true };
}

/** Enhance website suspension after a failed billing cycle. */
async function handleEnhanceSuspend(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const subscriptionId = String(payload.subscriptionId ?? job.target_id ?? "");
  const websiteId = payload.websiteId ? String(payload.websiteId) : null;
  const enhanceOrgId = payload.enhanceOrgId ? String(payload.enhanceOrgId) : null;

  if (websiteId && enhanceOrgId) {
    try {
      await EnhanceService.updateWebsite(enhanceOrgId, websiteId, {
        status: "disabled",
        isSuspended: true,
      });
    } catch (err: any) {
      if (!isNotFoundError(err)) {
        throw err;
      }
    }
  }

  await query(
    `UPDATE hosting_subscriptions SET status = 'suspended', updated_at = now() WHERE id = $1`,
    [subscriptionId],
  );

  try {
    await logActivity({
      userId: payload.userId ?? null,
      organizationId: job.organization_id,
      eventType: "hosting.billing.suspended",
      entityType: "hosting_subscription",
      entityId: subscriptionId,
      message: `Hosting subscription suspended due to insufficient balance: ${payload.reason ?? "unknown"}`,
      status: "warning",
    });
  } catch (logErr) {
    console.warn("Failed to log hosting.billing.suspended activity:", logErr);
  }

  return { suspended: true };
}

/** Enhance website reactivation after an overdue balance is recovered. */
async function handleEnhanceUnsuspend(job: ProvisioningJob): Promise<Record<string, any>> {
  const payload = job.payload as any;
  const subscriptionId = String(payload.subscriptionId ?? job.target_id ?? "");
  const websiteId = payload.websiteId ? String(payload.websiteId) : null;
  const enhanceOrgId = payload.enhanceOrgId ? String(payload.enhanceOrgId) : null;

  if (websiteId && enhanceOrgId) {
    try {
      await EnhanceService.updateWebsite(enhanceOrgId, websiteId, {
        status: "active",
        isSuspended: false,
      });
    } catch (err: any) {
      if (!isNotFoundError(err)) {
        throw err;
      }
    }
  }

  await query(
    `UPDATE hosting_subscriptions SET status = 'active', updated_at = now() WHERE id = $1`,
    [subscriptionId],
  );

  try {
    await logActivity({
      userId: payload.actorUserId ?? payload.userId ?? null,
      organizationId: job.organization_id,
      eventType: "hosting.billing.recovered",
      entityType: "hosting_subscription",
      entityId: subscriptionId,
      message: `Hosting subscription recovered after overdue billing payment for ${payload.domain ?? subscriptionId}`,
      status: "success",
    });
  } catch (logErr) {
    console.warn("Failed to log hosting.billing.recovered activity:", logErr);
  }

  return { recovered: true };
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

export async function dispatchProvisioningJob(
  job: ProvisioningJob,
): Promise<Record<string, any>> {
  const key = `${job.provider}.${job.action}`;
  switch (key) {
    case "linode.create":
      return handleLinodeCreate(job);
    case "linode.terminate":
      return handleLinodeTerminate(job);
    case "linode.suspend":
      return handleLinodeSuspend(job);
    case "linode.unsuspend":
      return handleLinodeUnsuspend(job);
    case "enhance.create":
      return handleEnhanceCreate(job);
    case "enhance.terminate":
      return handleEnhanceTerminate(job);
    case "enhance.suspend":
      return handleEnhanceSuspend(job);
    case "enhance.unsuspend":
      return handleEnhanceUnsuspend(job);
    default:
      throw new Error(`No provisioning handler registered for ${key}`);
  }
}
