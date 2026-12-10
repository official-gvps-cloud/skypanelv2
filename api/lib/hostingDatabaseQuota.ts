import { EnhanceService } from "../services/enhanceService.js";
import { getEnhanceWebsiteOrgId } from "./hostingEnhanceOrg.js";
import type { HostingSubscriptionWithEnhanceOrg } from "./hostingEnhanceOrg.js";

/**
 * Database count resources tracked by Enhance subscriptions.
 * @see repo-docs/enhance-oas3-api.yaml — `ResourceName` enum (mysqlDbs, postgresqlDbs).
 */
export type DatabaseFlavorResource = "mysqlDbs" | "postgresqlDbs";

export interface DatabaseQuota {
  /** True when the plan enforces a finite cap (`total` is a non-negative integer). */
  limited: boolean;
  /** True when the resource has unlimited quota (`total` absent/null/-1). */
  unlimited: boolean;
  /** The plan cap, or null when unlimited. */
  total: number | null;
  /** Current number of databases in use (0 when unavailable). */
  usage: number;
}

export interface DatabaseQuotaCheck {
  exceeded: boolean;
  quota: DatabaseQuota;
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

/**
 * Build a quota snapshot from a raw Enhance `UsedResource` entry.
 *
 * Unlimited convention (matches `formatCount` in src/lib/hostingPlanFeatures.ts
 * and the Enhance OAS `Resource`/`UsedResource` "If not set, the resource has
 * unlimited quota" semantics): `total` of null/undefined/-1 => unlimited.
 * A real integer `>= 0` is treated as a finite cap (so `total: 0` correctly
 * blocks all creation).
 */
function buildQuota(total: number | null, usage: number | null): DatabaseQuota {
  const unlimited = total === null || total < 0;
  return {
    limited: !unlimited,
    unlimited,
    total: unlimited ? null : total,
    usage: usage ?? 0,
  };
}

/**
 * Read the live database quota for a hosting subscription from Enhance.
 *
 * Mirrors the transfer-resource pattern in api/routes/hosting/store.ts:487-513.
 * Fetches the subscription, finds the requested resource in `resources[]`, and
 * normalizes the quota.
 *
 * Fail-open: if the subscription id is missing, the Enhance call fails, or no
 * matching resource is present, returns an unlimited quota. We do not want a
 * transient Enhance hiccup to lock out all database creation.
 */
export async function getDatabaseQuota(
  subscription: HostingSubscriptionWithEnhanceOrg,
  flavor: DatabaseFlavorResource,
): Promise<DatabaseQuota> {
  const subscriptionId = subscription.enhance_subscription_id;
  if (!subscriptionId || typeof subscriptionId !== "string") {
    return buildQuota(null, 0);
  }

  let details: any;
  try {
    const orgId = getEnhanceWebsiteOrgId(subscription);
    details = await EnhanceService.getSubscription(orgId, subscriptionId);
  } catch {
    return buildQuota(null, 0);
  }

  const resources = details?.resources;
  if (!Array.isArray(resources)) {
    return buildQuota(null, 0);
  }

  const normalizedName = flavor.toLowerCase();
  const resource = resources.find(
    (r: any) => String(r?.name ?? "").toLowerCase() === normalizedName,
  );

  if (!resource) {
    return buildQuota(null, 0);
  }

  return buildQuota(readNumber(resource.total), readNumber(resource.usage));
}

/**
 * Check whether creating one more database of the given flavor would exceed the
 * subscription's plan quota.
 */
export async function checkDatabaseQuota(
  subscription: HostingSubscriptionWithEnhanceOrg,
  flavor: DatabaseFlavorResource,
): Promise<DatabaseQuotaCheck> {
  const quota = await getDatabaseQuota(subscription, flavor);
  const exceeded = quota.limited && quota.usage >= (quota.total ?? 0);
  return { exceeded, quota };
}
