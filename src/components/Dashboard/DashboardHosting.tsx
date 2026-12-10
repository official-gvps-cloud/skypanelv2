import { useMemo } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, Globe, Plus } from "lucide-react";

import { Badge } from "@/components/reui/badge";
import { IconStack } from "@/components/shared/icon-stack";
import { compactLedgerValue } from "@/lib/billingUtils";
import { isUnconvertedHostingTrial } from "@/hooks/useHosting";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { DashboardPaneMetrics } from "./DashboardPaneMetrics";
import { DashboardServiceCard } from "./DashboardServiceCard";
import { fadeUpItem } from "./motion";
import type { HostingServiceSummary } from "./types";
import {
  classifyHostingCard,
  hostingCardBadgeVariant,
} from "@/lib/hostingSubscriptionStatus";

interface DashboardHostingProps {
  services: HostingServiceSummary[];
  endedCount?: number;
  activeHostingServices: number;
  canViewBilling: boolean;
  canManageBilling: boolean;
  canManageHosting: boolean;
}

function hostingCycleIso(service: HostingServiceSummary): string | null {
  if (isUnconvertedHostingTrial(service)) {
    return service.trialEndsAt ?? null;
  }
  return service.nextBillingAt ?? null;
}

export function DashboardHosting({
  services,
  endedCount = 0,
  activeHostingServices,
  canViewBilling,
  canManageHosting,
}: DashboardHostingProps) {
  const reduced = usePrefersReducedMotion();
  const { formatLedgerHourly } = useMoneyFormat();
  const preview = useMemo(() => services.slice(0, 6), [services]);

  const monthlyTotal = useMemo(
    () =>
      services
        .filter((service) => classifyHostingCard(service).kind === "active")
        .reduce((sum, service) => sum + (service.priceMonthly ?? 0), 0),
    [services],
  );
  const monthly = compactLedgerValue(formatLedgerHourly(monthlyTotal));

  const metricCells = [
    {
      label: "Hosting active",
      value: String(activeHostingServices),
      status: "success" as const,
    },
    ...(canViewBilling
      ? [
          {
            label: "Monthly total",
            value: monthly.value,
            valueTitle: monthly.valueTitle,
          },
        ]
      : []),
  ];

  return (
    <motion.section
      variants={fadeUpItem(reduced)}
      className="flex w-full flex-col rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30 lg:min-h-0 lg:flex-1"
    >
      <DashboardPaneMetrics cells={metricCells} />

      <div className="flex flex-col rounded-lg border border-border bg-card lg:min-h-0 lg:flex-1">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
            Hosting services
          </div>
          <Link
            to="/hosting"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            Manage all
            <ArrowUpRight aria-hidden="true" className="size-3" />
          </Link>
        </header>

        {preview.length === 0 ? (
          <Empty className="border-0 py-8 lg:min-h-0 lg:flex-1">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                  <Globe className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>No active hosting subscriptions</EmptyTitle>
              <EmptyDescription>
                Create an Enhance hosting subscription to manage websites from the
                dashboard.
              </EmptyDescription>
            </EmptyHeader>
            {canManageHosting ? (
              <EmptyContent>
                <Button size="sm" asChild>
                  <Link to="/hosting/store">
                    <Plus className="mr-2 size-4" />
                    Create Hosting
                  </Link>
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {preview.map((service) => {
              const inTrial = isUnconvertedHostingTrial(service);
              const classified = classifyHostingCard(service);
              return (
                <DashboardServiceCard
                  key={service.id}
                  to={`/hosting/${service.id}`}
                  icon={<Globe />}
                  title={service.domain ?? "Hosting service"}
                  subtitle={service.planName ?? "Hosting plan"}
                  status={
                    <Badge
                      variant={hostingCardBadgeVariant(classified.kind)}
                      size="sm"
                    >
                      {inTrial ? "trial" : classified.label}
                    </Badge>
                  }
                  remaining={
                    classified.showRunway ? (
                      <CycleRemaining
                        iso={hostingCycleIso(service)}
                        prefix={inTrial ? "Trial" : undefined}
                      />
                    ) : classified.errorReason ? (
                      <span className="text-xs text-destructive">{classified.errorReason}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Ended</span>
                    )
                  }
                />
              );
            })}
          </div>
        )}
        {endedCount > 0 ? (
          <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
            {endedCount === 1
              ? "1 ended subscription is hidden from this grid."
              : `${endedCount} ended subscriptions are hidden from this grid.`}{" "}
            <Link to="/hosting" className="font-medium text-primary hover:underline">
              View history
            </Link>
          </div>
        ) : null}
      </div>
    </motion.section>
  );
}
