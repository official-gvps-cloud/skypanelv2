import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { RiInformationLine } from "@remixicon/react";

import { IconStack } from "@/components/shared/icon-stack";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty";
import {
  bucketActivityType,
  activityBucketIcon,
  activityStatusOverrideIcon,
  type ActivityBucket,
  type ActivityStatus,
} from "@/lib/activityVisuals";
import { cn, formatRelativeTime } from "@/lib/utils";
import { fadeUpItem, staggerContainer } from "./motion";
import type { ActivityItem } from "./types";

interface DashboardActivityProps {
  activities: ActivityItem[];
}

const bucketDetail: Record<ActivityBucket, string> = {
  vps: "VPS event",
  billing: "Billing event",
  support: "Support update",
  system: "System event",
};

/** Tinted icon dot on the rail — cut out of the hairline with a card-border ring. */
const dotTint: Record<ActivityStatus, string> = {
  success: "bg-success/20 text-success",
  warning: "bg-warning/20 text-warning",
  error: "bg-destructive/20 text-destructive",
  info: "bg-primary/20 text-primary",
};

/**
 * Right-hand activity rail: compact vertical timeline with tinted icon dots,
 * one-line messages, and relative timestamps.
 */
export function DashboardActivity({ activities }: DashboardActivityProps) {
  const reduced = usePrefersReducedMotion();
  const items = activities.slice(0, 8);

  return (
    <motion.section
      variants={staggerContainer(reduced)}
      className="flex w-full flex-col rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30 lg:min-h-0 lg:flex-1"
      aria-label="Recent activity"
    >
      <header className="flex items-center justify-between border-b border-border bg-card px-4 py-3">
        <div className="text-xs font-bold uppercase tracking-widest text-foreground">
          Recent activity
        </div>
        <Link
          to="/activity"
          className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline"
        >
          Log
        </Link>
      </header>

      <div className="flex-1 bg-card px-4 py-6">
        {items.length === 0 ? (
          <Empty className="border-0 py-6">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                  <RiInformationLine className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyDescription>
                Activity will appear here after your next deployment or billing
                event
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="relative">
            <div
              aria-hidden="true"
              className="absolute bottom-4 left-2.5 top-2 w-px bg-border"
            />
            {items.map((activity, index) => {
              const bucket = bucketActivityType(activity.type);
              const Icon =
                activityStatusOverrideIcon[activity.status] ??
                activityBucketIcon[bucket];
              const isLast = index === items.length - 1;

              return (
                <motion.div
                  key={activity.id}
                  variants={fadeUpItem(reduced)}
                  className={cn(
                    "group relative pl-8",
                    isLast ? "pb-2" : "pb-6",
                  )}
                >
                  <div
                    aria-hidden="true"
                    className={cn(
                      "absolute left-0 top-1 z-10 flex size-5 items-center justify-center rounded-full border-2 border-background transition-transform group-hover:scale-110",
                      dotTint[activity.status],
                    )}
                  >
                    <Icon className="size-2.5" aria-hidden="true" />
                  </div>
                  <div className="text-xs font-medium leading-snug text-foreground">
                    {activity.message}
                  </div>
                  <div className="mt-1 text-[9px] uppercase tracking-tight text-muted-foreground">
                    {formatRelativeTime(activity.timestamp)} ·{" "}
                    {bucketDetail[bucket]}
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </motion.section>
  );
}
