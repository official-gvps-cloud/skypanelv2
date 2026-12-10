// Adapted from @7ovr/activity-3 (https://7ovr.com/r/activity-3.json)
// Renders the dashboard's recent-activity feed as the 7ovr audit-log list
// (icon tile + two-line title/detail + type tag + timestamp). Data-driven
// version of the demo block — no hardcoded events. Lives inside the
// dashboard's RECENT ACTIVITY TerminalPanel, so it intentionally renders
// only the list (no outer card shell or header row).

import { RiInformationLine } from "@remixicon/react";

import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  type ActivityStatus,
  bucketActivityType,
  activityBucketIcon,
  activityStatusOverrideIcon,
  activityTileTint,
  type ActivityBucket,
} from "@/lib/activityVisuals";

export type { ActivityStatus };

export interface ActivityFeed3Item {
  id: string;
  /** Raw type from the API (e.g. "vps", "billing", "auth", "theme.updated"). Bucketed internally. */
  type: string;
  message: string;
  timestamp: string;
  status: ActivityStatus;
}

export interface ActivityFeed3Props {
  activities: ActivityFeed3Item[];
  isLoading?: boolean;
}

const bucketTag: Record<ActivityBucket, string> = {
  vps: "VPS",
  billing: "BILLING",
  support: "SUPPORT",
  system: "SYSTEM",
};

const bucketDetail: Record<ActivityBucket, string> = {
  vps: "VPS event",
  billing: "Billing event",
  support: "Support update",
  system: "System event",
};

const timestampFormatter =
  typeof Intl !== "undefined"
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

function formatTimestamp(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return timestampFormatter ? timestampFormatter.format(date) : date.toLocaleString();
}

export function ActivityFeed3({ activities, isLoading = false }: ActivityFeed3Props) {
  if (isLoading) {
    return (
      <ul className="flex flex-col divide-y divide-border">
        {Array.from({ length: 4 }).map((_, i) => (
          <li key={i} className="flex items-start gap-3 py-4">
            <Skeleton className="size-9 shrink-0" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-3 w-16 shrink-0" />
          </li>
        ))}
      </ul>
    );
  }

  if (activities.length === 0) {
    return (
      <Empty className="border-0 py-10">
        <EmptyHeader>
          <EmptyMedia>
            <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
              <RiInformationLine className="size-5 text-primary" />
            </IconStack>
          </EmptyMedia>
          <EmptyDescription>
            Activity will appear here after your next deployment or billing event
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border">
      {activities.map((activity) => {
        const bucket = bucketActivityType(activity.type);
        const Icon =
          activityStatusOverrideIcon[activity.status] ??
          activityBucketIcon[bucket];
        return (
          <li key={activity.id} className="flex items-start gap-3 py-4 first:pt-0 last:pb-0">
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center border",
                activityTileTint[activity.status],
              )}
            >
              <Icon className="size-4.5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-semibold">{activity.message}</h3>
                <Badge variant="outline" className="shrink-0">
                  {bucketTag[bucket]}
                </Badge>
              </div>
              <p className="text-xs/relaxed text-muted-foreground">
                {bucketDetail[bucket]}
              </p>
            </div>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {formatTimestamp(activity.timestamp)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default ActivityFeed3;
