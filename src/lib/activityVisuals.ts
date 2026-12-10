/**
 * Shared activity / notification icon tiles.
 * Used by dashboard DashboardActivity and header NotificationDropdown so both
 * surfaces use the same bucket icons + design-token tints (not hardcode
 * emerald/amber/red/blue status discs).
 */

import {
  RiServerLine,
  RiWallet3Line,
  RiCustomerService2Line,
  RiInformationLine,
  RiErrorWarningLine,
  RiAlertLine,
  type RemixiconComponentType,
} from "@remixicon/react";

export type ActivityStatus = "success" | "warning" | "error" | "info";

/** The four visual buckets the feed can render. Anything not vps/billing/support → system. */
export type ActivityBucket = "vps" | "billing" | "support" | "system";

export type ActivityIconComponent = RemixiconComponentType;

/**
 * Normalize a raw API type string into one of the four render buckets.
 * Handles dotted action types ("auth.session_revoked", "vps.created") by
 * taking the category before the first dot, then mapping known synonyms.
 * Also handles entity_type values like "support_ticket" (underscore form).
 * Unknown categories (auth, theme, session, blog, ssh, hosting, ...) → system.
 */
export function bucketActivityType(raw: string): ActivityBucket {
  const category = (raw ?? "")
    .toLowerCase()
    .split(/[._]/)[0]
    .trim();
  if (category === "vps" || category === "server") return "vps";
  if (
    category === "billing" ||
    category === "payment" ||
    category === "wallet"
  ) {
    return "billing";
  }
  if (
    category === "support" ||
    category === "ticket"
  ) {
    return "support";
  }
  return "system";
}

export const activityBucketIcon: Record<
  ActivityBucket,
  ActivityIconComponent
> = {
  vps: RiServerLine,
  billing: RiWallet3Line,
  support: RiCustomerService2Line,
  system: RiInformationLine,
};

/**
 * Status glyphs that override the bucket icon. Only error/warning get an
 * override — routine success/info events show the type icon so a login or
 * theme change isn't rendered as a ✓ checkmark.
 */
export const activityStatusOverrideIcon: Partial<
  Record<ActivityStatus, ActivityIconComponent>
> = {
  warning: RiAlertLine,
  error: RiErrorWarningLine,
};

/** Tint for the icon tile border/bg (design tokens, not hardcode greens). */
export const activityTileTint: Record<ActivityStatus, string> = {
  success: "border-primary/40 bg-primary/10 text-primary",
  warning: "border-muted-foreground/40 bg-muted text-muted-foreground",
  error: "border-destructive/50 bg-destructive/10 text-destructive",
  info: "border-primary/25 bg-primary/5 text-muted-foreground",
};

export function resolveActivityIcon(
  typeOrEntity: string,
  status: ActivityStatus,
): ActivityIconComponent {
  const bucket = bucketActivityType(typeOrEntity);
  return (
    activityStatusOverrideIcon[status] ?? activityBucketIcon[bucket]
  );
}
