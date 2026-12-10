import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowUpRight, Container, Plus } from "lucide-react";

import { IconStack } from "@/components/shared/icon-stack";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { apiClient } from "@/lib/api";
import { platformKeys } from "@/hooks/usePlatform";
import { PlatformServerStatus, platformCancelCopy } from "@/lib/platformStatus";
import { formatBytes } from "@/lib/metricsFormat";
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
import { LiveMetricBar } from "@/components/services/LiveMetricBar";
import { DashboardPaneMetrics } from "./DashboardPaneMetrics";
import { DashboardServiceCard } from "./DashboardServiceCard";
import { fadeUpItem } from "./motion";

export type DashboardPlatformServer = {
  id: string;
  label: string;
  status: string;
  deploy_type?: string | null;
  stack_slug?: string | null;
  rdns_hostname?: string | null;
  period_end?: string | null;
  cancel_at_period_end?: boolean;
  price_monthly?: number | string | null;
  agent_connected?: boolean | null;
};

interface DashboardPlatformProps {
  servers: DashboardPlatformServer[];
  canManagePlatform: boolean;
}

type PlatformMetricsPayload = {
  metrics?: {
    cpuPercent?: number | null;
    memFreeBytes?: number | null;
    memTotalBytes?: number | null;
  };
};

function ramPercent(metrics: PlatformMetricsPayload["metrics"] | undefined): number | null {
  const total = metrics?.memTotalBytes;
  const free = metrics?.memFreeBytes;
  if (typeof total !== "number" || total <= 0 || typeof free !== "number") return null;
  return Math.min(100, Math.max(0, ((total - free) / total) * 100));
}

export function DashboardPlatform({
  servers,
  canManagePlatform,
}: DashboardPlatformProps) {
  const reduced = usePrefersReducedMotion();
  const { formatPrice } = useMoneyFormat();
  const live = useMemo(
    () => servers.filter((s) => s.status !== "destroyed"),
    [servers],
  );
  const ready = live.filter((s) => s.status === "ready" && !s.cancel_at_period_end).length;
  const monthly = live
    .filter((s) => !s.cancel_at_period_end)
    .reduce((sum, s) => sum + (parseFloat(String(s.price_monthly)) || 0), 0);
  const preview = useMemo(() => live.slice(0, 6), [live]);
  const previewIds = useMemo(() => preview.map((s) => s.id), [preview]);
  const metricsQueries = useQueries({
    queries: previewIds.map((id) => ({
      queryKey: platformKeys.metrics(id),
      queryFn: async () =>
        (await apiClient.get(`/platform/servers/${id}/metrics`)) as PlatformMetricsPayload,
      enabled: Boolean(id),
      staleTime: 30_000,
    })),
  });
  const metricsById = useMemo(() => {
    const map = new Map<string, PlatformMetricsPayload["metrics"]>();
    previewIds.forEach((id, index) => {
      map.set(id, metricsQueries[index]?.data?.metrics);
    });
    return map;
  }, [previewIds, metricsQueries]);
  const installable = live.filter(
    (s) => s.status === "ready" && (s.deploy_type || "docker") === "docker" && !s.stack_slug,
  );
  const installHref =
    installable.length === 1
      ? `/app-platform/store?serverId=${installable[0].id}`
      : installable.length > 1
        ? `/app-platform/${installable[0].id}/apps`
        : null;

  const metricCells = [
    {
      label: "Ready servers",
      value: String(ready),
      status: "success" as const,
    },
    {
      label: "Monthly prepaid",
      value: formatPrice(monthly),
      valueTitle: `${live.length} server${live.length === 1 ? "" : "s"} on this organization`,
    },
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
            App servers
          </div>
          <div className="flex items-center gap-4">
            {canManagePlatform && installHref ? (
              <Link
                to={installHref}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                Install an app
                <ArrowUpRight aria-hidden="true" className="size-3" />
              </Link>
            ) : null}
            <Link
              to="/app-platform"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              Manage all
              <ArrowUpRight aria-hidden="true" className="size-3" />
            </Link>
          </div>
        </header>

        {preview.length === 0 ? (
          <Empty className="border-0 py-8 lg:min-h-0 lg:flex-1">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                  <Container className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>No App Platform servers</EmptyTitle>
              <EmptyDescription>
                Create a dedicated Docker server, then install WordPress, n8n, or 40+ apps on it.
              </EmptyDescription>
            </EmptyHeader>
            {canManagePlatform ? (
              <EmptyContent>
                <Button size="sm" asChild>
                  <Link to="/app-platform/new">
                    <Plus className="mr-2 size-4" />
                    New server
                  </Link>
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {preview.map((server) => {
              const metrics = metricsById.get(server.id);
              const cpu =
                typeof metrics?.cpuPercent === "number" ? metrics.cpuPercent : null;
              const ram = ramPercent(metrics);
              const ramFallback =
                typeof metrics?.memTotalBytes === "number" && metrics.memTotalBytes > 0
                  ? formatBytes(metrics.memTotalBytes)
                  : "—";
              return (
                <DashboardServiceCard
                  key={server.id}
                  to={`/app-platform/${server.id}/overview`}
                  icon={<Container />}
                  title={server.label}
                  subtitle={server.rdns_hostname || "hostname pending"}
                  status={
                    <PlatformServerStatus
                      status={server.status}
                      agentConnected={server.agent_connected}
                    />
                  }
                  remaining={
                    server.cancel_at_period_end ? (
                      <span className="text-[11px] text-muted-foreground">
                        {platformCancelCopy(server.period_end)}
                      </span>
                    ) : (
                      <CycleRemaining iso={server.period_end} prefix="Period" />
                    )
                  }
                  metrics={
                    <div className="grid grid-cols-2 gap-3">
                      <LiveMetricBar label="CPU" percent={cpu} fallback="No sample" />
                      <LiveMetricBar label="RAM" percent={ram} fallback={ramFallback} />
                    </div>
                  }
                />
              );
            })}
          </div>
        )}
      </div>
    </motion.section>
  );
}
