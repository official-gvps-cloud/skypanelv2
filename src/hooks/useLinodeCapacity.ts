/**
 * Shared hook for Linode capacity/constraint data.
 * Powers region service-gap warnings and plan-type availability filtering
 * across Regions, VPS Plans, and Linode Account sections.
 *
 * Data source: GET /admin/linode/capacity — which calls:
 *   - Linode GET /regions/availability  (per region×plan available flag)
 *   - Linode GET /account/availability   (per region: which services exist)
 */
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";

export interface LinodeRegionAvailability {
  region: string;
  plan: string;
  available: boolean;
}

export interface LinodeAccountAvailability {
  region: string;
  available: string[];
  unavailable: string[];
}

export interface LinodeCapacityResponse {
  constrainedPlans: LinodeRegionAvailability[];
  accountAvailability: LinodeAccountAvailability[];
  summary: {
    totalRegionPlanCombos: number;
    constrainedCombos: number;
    regionsWithServiceGaps: number;
  };
}

/**
 * Fetch Linode capacity data and derive useful lookups.
 * staleTime 2 min — capacity changes infrequently and the upstream
 * call is slow.
 */
export function useLinodeCapacity() {
  const query = useQuery({
    queryKey: ["admin", "linode-capacity"],
    queryFn: () => apiClient.get<LinodeCapacityResponse>("/admin/linode/capacity"),
    staleTime: 120_000,
    retry: 1,
  });

  return query;
}

// -----------------------------------------------------------------------
// Derived helpers (pure, no React dependency — safe to call in useMemo)
// -----------------------------------------------------------------------

/**
 * Plan IDs that are unavailable in EVERY region Linode reports on.
 * These are truly undeployable and should be hidden/excluded from plan
 * creation dropdowns.
 */
export function getFullyConstrainedPlanIds(
  data: LinodeCapacityResponse | undefined,
): Set<string> {
  if (!data?.constrainedPlans?.length) return new Set();

  // Build a map: planId → total reports, planId → unavailable count
  const unavailable = new Map<string, number>();

  // constrainedPlans only lists unavailable combos, so we also need
  // the total count from all region/plan combos. The summary has
  // totalRegionPlanCombos, but we need per-plan granularity.
  // Instead, we use accountAvailability to know which regions exist,
  // then cross-reference constrainedPlans.
  const allRegions = new Set(
    (data.accountAvailability || []).map((a) => a.region),
  );

  for (const row of data.constrainedPlans) {
    unavailable.set(row.plan, (unavailable.get(row.plan) ?? 0) + 1);
  }

  // If a plan is constrained in all known regions, it's fully undeployable
  const fullyConstrained = new Set<string>();
  for (const [planId, count] of unavailable) {
    if (allRegions.size > 0 && count >= allRegions.size) {
      fullyConstrained.add(planId);
    }
  }
  return fullyConstrained;
}

/**
 * Set of plan IDs that are unavailable in at least one region (but maybe
 * available in others). Used to show a warning badge without hiding the plan.
 */
export function getPartiallyConstrainedPlanIds(
  data: LinodeCapacityResponse | undefined,
): Set<string> {
  if (!data?.constrainedPlans?.length) return new Set();
  const fully = getFullyConstrainedPlanIds(data);
  const partial = new Set<string>();
  for (const row of data.constrainedPlans) {
    if (!fully.has(row.plan)) {
      partial.add(row.plan);
    }
  }
  return partial;
}

/**
 * Map of regionId → array of unavailable service names
 * (e.g. "Linodes", "NodeBalancers", "Block Storage", "Kubernetes").
 * Used to show service-gap warnings on the Regions page.
 */
export function getRegionServiceGaps(
  data: LinodeCapacityResponse | undefined,
): Map<string, string[]> {
  const gaps = new Map<string, string[]>();
  if (!data?.accountAvailability?.length) return gaps;
  for (const avail of data.accountAvailability) {
    if (avail.unavailable?.length) {
      gaps.set(avail.region, avail.unavailable);
    }
  }
  return gaps;
}

/**
 * Set of region IDs where a specific plan type is unavailable.
 * Used to filter the region list in the VPS Plan wizard.
 */
export function getUnavailableRegionsForPlan(
  data: LinodeCapacityResponse | undefined,
  planId: string,
): Set<string> {
  const regions = new Set<string>();
  if (!data?.constrainedPlans?.length) return regions;
  for (const row of data.constrainedPlans) {
    if (row.plan === planId) {
      regions.add(row.region);
    }
  }
  return regions;
}
