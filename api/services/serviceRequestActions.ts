import { query, transaction } from "../lib/database.js";
import { BillingService } from "./billingService.js";
import { EgressBillingService } from "./egressBillingService.js";
import { linodeService } from "./linodeService.js";
import { PlatformBillingService } from "./platformBillingService.js";
import {
  enqueueProvisioningJob,
  processProvisioningJobById,
} from "./provisioningQueueService.js";
import { RefundService } from "./refundService.js";
import {
  ServiceRequestError,
  type ServiceRequestRecord,
} from "./serviceRequestService.js";
import { isPlatformIncludedConfig } from "../lib/platformInstance.js";
import { isInstanceBusy } from "../routes/vps/shared/utils.js";

export type ServiceRequestExecution =
  | { outcome: "completed"; note?: string }
  | { outcome: "approved"; note?: string };

function payloadString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function listServicesForOrganization(input: {
  organizationId: string;
  serviceType: ServiceRequestRecord["service_type"];
}): Promise<Array<{ id: string; label: string }>> {
  if (input.serviceType === "vps") {
    const result = await query(
      `SELECT id, label
       FROM vps_instances
       WHERE organization_id = $1 AND deleted_at IS NULL
       ORDER BY label ASC
       LIMIT 100`,
      [input.organizationId],
    );
    return result.rows.map((row: { id: string; label: string | null }) => ({
      id: String(row.id),
      label: row.label || String(row.id),
    }));
  }
  if (input.serviceType === "hosting") {
    const result = await query(
      `SELECT id, domain
       FROM hosting_subscriptions
       WHERE organization_id = $1 AND status <> 'cancelled'
       ORDER BY domain ASC
       LIMIT 100`,
      [input.organizationId],
    );
    return result.rows.map((row: { id: string; domain: string | null }) => ({
      id: String(row.id),
      label: row.domain || String(row.id),
    }));
  }
  const result = await query(
    `SELECT id, label
     FROM platform_servers
     WHERE organization_id = $1 AND status <> 'destroyed'
     ORDER BY label ASC
     LIMIT 100`,
    [input.organizationId],
  );
  return result.rows.map((row: { id: string; label: string | null }) => ({
    id: String(row.id),
    label: row.label || String(row.id),
  }));
}

export async function executeApprovedServiceRequest(
  request: ServiceRequestRecord,
  actorUserId: string,
): Promise<ServiceRequestExecution> {
  if (request.kind === "transfer") {
    return { outcome: "approved", note: "Transfer stays staff-mediated. Open the service to finish it." };
  }

  if (request.kind === "cancellation") {
    if (request.service_type === "hosting") {
      await cancelHostingSubscription(request, actorUserId);
      return { outcome: "completed" };
    }
    if (request.service_type === "vps") {
      await cancelVpsInstance(request, actorUserId);
      return { outcome: "completed" };
    }
    await PlatformBillingService.cancelAtPeriodEnd(
      request.service_id,
      request.organization_id,
      actorUserId,
    );
    return { outcome: "completed" };
  }

  if (request.service_type === "vps") {
    const targetPlanType = payloadString(request.payload, "target_plan_type");
    if (!targetPlanType) {
      return {
        outcome: "approved",
        note: "No target plan on this request. Open the VPS Change Plan UI to finish it.",
      };
    }
    await resizeVpsInstance(request, actorUserId, targetPlanType);
    return { outcome: "completed" };
  }

  return {
    outcome: "approved",
    note: "Plan changes for this service still run on the product page.",
  };
}

async function cancelHostingSubscription(
  request: ServiceRequestRecord,
  actorUserId: string,
): Promise<void> {
  const result = await query(
    `SELECT hs.id, hs.domain, hs.status, hs.organization_id
     FROM hosting_subscriptions hs
     WHERE hs.id = $1 AND hs.organization_id = $2`,
    [request.service_id, request.organization_id],
  );
  const sub = result.rows[0];
  if (!sub) {
    throw new ServiceRequestError("Hosting subscription not found", 404, "SERVICE_NOT_FOUND");
  }
  if (sub.status === "cancelled") {
    return;
  }

  const terminateJob = await enqueueProvisioningJob({
    organizationId: request.organization_id,
    provider: "enhance",
    action: "terminate",
    targetType: "hosting_subscription",
    targetId: request.service_id,
    payload: {
      subscriptionId: request.service_id,
      userId: actorUserId,
      domain: sub.domain,
    },
    userId: actorUserId,
  });
  await processProvisioningJobById(terminateJob.id, { rescheduleOnFailure: false });

  try {
    await RefundService.createProratedHostingRefund(request.service_id, actorUserId);
  } catch (refundError) {
    console.error("Failed to create prorated hosting refund (non-fatal):", refundError);
  }
}

async function cancelVpsInstance(
  request: ServiceRequestRecord,
  actorUserId: string,
): Promise<void> {
  const rowRes = await query(
    `SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2`,
    [request.service_id, request.organization_id],
  );
  const row = rowRes.rows[0];
  if (!row) {
    throw new ServiceRequestError("VPS not found", 404, "SERVICE_NOT_FOUND");
  }
  if (isPlatformIncludedConfig(row.configuration)) {
    throw new ServiceRequestError("VPS not found", 404, "SERVICE_NOT_FOUND");
  }
  if (row.status === "deleted") {
    return;
  }

  const providerInstanceId = Number(row.provider_instance_id);
  try {
    await BillingService.finalizeVPSDeletion(
      String(request.service_id),
      request.organization_id,
      row.label,
    );
  } catch (settleErr) {
    console.warn(`VPS deletion settle failed for ${request.service_id}:`, settleErr);
  }

  if ((row.provider_type || "linode") === "linode") {
    await EgressBillingService.captureDeletionSnapshot(String(request.service_id));
  }

  const terminateJob = await enqueueProvisioningJob({
    organizationId: request.organization_id,
    provider: "linode",
    action: "terminate",
    targetType: "vps_instance",
    targetId: String(request.service_id),
    payload: {
      vpsInstanceId: String(request.service_id),
      providerInstanceId: Number.isFinite(providerInstanceId) ? providerInstanceId : null,
      label: row.label,
      userId: actorUserId,
    },
    userId: actorUserId,
  });
  await processProvisioningJobById(terminateJob.id, { rescheduleOnFailure: false });
}

async function resizeVpsInstance(
  request: ServiceRequestRecord,
  actorUserId: string,
  type: string,
): Promise<void> {
  const rowRes = await query(
    `SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2`,
    [request.service_id, request.organization_id],
  );
  const row = rowRes.rows[0];
  if (!row) {
    throw new ServiceRequestError("VPS not found", 404, "SERVICE_NOT_FOUND");
  }
  if (isPlatformIncludedConfig(row.configuration)) {
    throw new ServiceRequestError("VPS not found", 404, "SERVICE_NOT_FOUND");
  }
  if (isInstanceBusy(row.status)) {
    throw new ServiceRequestError(
      `This server is currently ${row.status}. Wait before changing its plan.`,
      409,
      "INSTANCE_BUSY",
    );
  }

  const providerInstanceId = Number(row.provider_instance_id);
  const providerId = row.provider_id;
  let targetPlanRes = await query(
    `SELECT id, name, provider_plan_id, base_price, markup_price
     FROM vps_plans
     WHERE provider_plan_id = $1 AND provider_id = $2 AND active = true
     LIMIT 1`,
    [type, providerId],
  );
  if (targetPlanRes.rows.length === 0) {
    targetPlanRes = await query(
      `SELECT id, name, provider_plan_id, base_price, markup_price
       FROM vps_plans
       WHERE id = $1 AND provider_id = $2 AND active = true
       LIMIT 1`,
      [type, providerId],
    );
  }
  if (targetPlanRes.rows.length === 0) {
    throw new ServiceRequestError(
      "The selected plan is not available.",
      400,
      "PLAN_NOT_FOUND",
    );
  }

  const targetPlan = targetPlanRes.rows[0];
  const newPlanUuid = String(targetPlan.id);
  const newProviderPlanId =
    typeof targetPlan.provider_plan_id === "string" ? targetPlan.provider_plan_id.trim() : "";
  const newPlanName = targetPlan.name || newProviderPlanId || "new plan";
  if (!newProviderPlanId) {
    throw new ServiceRequestError(
      "The selected plan is missing its provider plan id.",
      400,
      "PLAN_INVALID",
    );
  }
  if (newPlanUuid === row.plan_id) {
    throw new ServiceRequestError("This server is already on that plan.", 400, "NOOP_RESIZE");
  }

  const migrationType =
    payloadString(request.payload, "migration_type") === "cold" ? "cold" : "warm";
  await linodeService.resizeLinodeInstance(providerInstanceId, newProviderPlanId, {
    allow_auto_disk_resize: true,
    migration_type: migrationType,
  });

  const existingConfig =
    row.configuration && typeof row.configuration === "object"
      ? (row.configuration as Record<string, unknown>)
      : {};
  const nextConfig: Record<string, unknown> = {
    ...existingConfig,
    type: newProviderPlanId,
    pending_plan_id: newPlanUuid,
    pending_provider_plan_id: newProviderPlanId,
  };

  const oldPlanRes = await query(
    `SELECT id, name, base_price, markup_price FROM vps_plans WHERE id::text = $1 OR provider_plan_id = $1 LIMIT 1`,
    [row.plan_id],
  );
  const oldPlan = oldPlanRes.rows[0] || null;
  const oldPlanName = oldPlan?.name || row.plan_id || "previous plan";
  let oldHourlyRate = 0;
  if (oldPlan) {
    oldHourlyRate = ((parseFloat(oldPlan.base_price) || 0) + (parseFloat(oldPlan.markup_price) || 0)) / 730;
  }

  let settleStatus: "billed" | "failed" = "billed";
  let partialCharge = 0;
  const billingPeriodEnd = new Date();
  let billingPeriodStart = new Date();

  await transaction(async (client) => {
    const locked = await client.query(
      `SELECT id, last_billed_at, created_at FROM vps_instances WHERE id = $1 FOR UPDATE`,
      [request.service_id],
    );
    if (locked.rows.length === 0) {
      throw new ServiceRequestError("Instance disappeared during resize settle", 409, "INSTANCE_GONE");
    }
    const live = locked.rows[0];
    billingPeriodStart = live.last_billed_at
      ? new Date(live.last_billed_at)
      : new Date(live.created_at);
    const hoursElapsed = Math.max(
      (billingPeriodEnd.getTime() - billingPeriodStart.getTime()) / (1000 * 60 * 60),
      0,
    );
    partialCharge = Number((oldHourlyRate * hoursElapsed).toFixed(6));

    if (partialCharge > 0) {
      const walletResult = await client.query(
        `SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE`,
        [request.organization_id],
      );
      if (walletResult.rows.length === 0) {
        settleStatus = "failed";
      } else {
        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < partialCharge) {
          settleStatus = "failed";
        } else {
          const newBalance = Number((currentBalance - partialCharge).toFixed(6));
          await client.query(
            `UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2`,
            [newBalance, walletResult.rows[0].id],
          );
          await client.query(
            `INSERT INTO payment_transactions
               (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
             VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)`,
            [
              request.organization_id,
              -partialCharge,
              `Plan change settle — ${row.label} (${oldPlanName} → ${newPlanName})`,
              JSON.stringify({
                balance_before: currentBalance,
                balance_after: newBalance,
                reason: "plan_change_settle",
              }),
            ],
          );
        }
      }
    }

    await client.query(
      `UPDATE vps_instances
         SET plan_id = $1,
             configuration = $2::jsonb,
             status = 'migrating',
             last_billed_at = CASE WHEN $4::boolean THEN $3::timestamptz ELSE last_billed_at END,
             updated_at = NOW()
       WHERE id = $5`,
      [
        newPlanUuid,
        JSON.stringify(nextConfig),
        billingPeriodEnd,
        settleStatus === "billed" || partialCharge <= 0,
        request.service_id,
      ],
    );
  });

  try {
    await query(
      `INSERT INTO vps_billing_cycles (
         vps_instance_id, organization_id, billing_period_start, billing_period_end,
         hourly_rate, total_amount, status, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        request.service_id,
        request.organization_id,
        billingPeriodStart,
        billingPeriodEnd,
        Number(oldHourlyRate.toFixed(6)),
        partialCharge,
        settleStatus,
        JSON.stringify({
          reason: "plan_change_settle",
          source: "service_request",
          service_request_id: request.id,
          actor_user_id: actorUserId,
          old_plan_name: oldPlanName,
          new_plan_name: newPlanName,
        }),
      ],
    );
  } catch (cycleErr) {
    console.warn("Failed to record plan-change settle billing cycle:", cycleErr);
  }
}
