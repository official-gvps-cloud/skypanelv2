import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, Plus, Server } from "lucide-react";

import { Badge } from "@/components/reui/badge";
import { IconStack } from "@/components/shared/icon-stack";
import { formatGigabytes } from "@/lib/formatters";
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
import { LiveMetricBar } from "@/components/services/LiveMetricBar";
import { DashboardPaneMetrics } from "./DashboardPaneMetrics";
import { DashboardServiceCard } from "./DashboardServiceCard";
import { fadeUpItem } from "./motion";
import type { VPSStats } from "./types";

interface DashboardVpsFleetProps {
  instances: VPSStats[];
  canCreateVps: boolean;
  /** Instances not in a healthy state (stopped / provisioning / error). */
  flagged: number;
  averageCpu: number | null;
}

function statusBadgeVariant(status: VPSStats["status"]) {
  switch (status) {
    case "running":
      return "success-light" as const;
    case "stopped":
      return "secondary" as const;
    case "error":
      return "destructive-light" as const;
    default:
      return "warning-light" as const;
  }
}

function liveCpuPercent(instance: VPSStats): number | null {
  const sample =
    instance.metrics?.cpu?.summary?.last ??
    instance.metrics?.cpu?.summary?.average ??
    (instance.cpu > 0 ? instance.cpu : null);
  return typeof sample === "number" && Number.isFinite(sample) ? sample : null;
}

export function DashboardVpsFleet({
  instances,
  canCreateVps,
  flagged,
  averageCpu,
}: DashboardVpsFleetProps) {
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const { formatPrice, formatPriceHourly } = useMoneyFormat();
  const rows = useMemo(() => instances.slice(0, 6), [instances]);
  const runningCount = useMemo(
    () => instances.filter((instance) => instance.status === "running").length,
    [instances],
  );
  const totalHourly = useMemo(
    () => instances.reduce((sum, instance) => sum + (instance.hourlyRate ?? 0), 0),
    [instances],
  );
  const totalMonthly = useMemo(
    () => instances.reduce((sum, instance) => sum + (instance.monthlyRate ?? 0), 0),
    [instances],
  );

  const metricCells = [
    {
      label: "VPS active",
      value: String(runningCount),
      status: (flagged > 0 ? "warning" : "success") as "warning" | "success",
      ...(flagged > 0
        ? {
            context: (
              <Badge variant="warning-light" size="sm" className="font-normal">
                <span className="tabular-nums font-medium">{flagged}</span>{" "}
                need attention
              </Badge>
            ),
          }
        : {}),
    },
    ...(averageCpu !== null
      ? [
          {
            label: "Avg CPU",
            value: `${averageCpu.toFixed(1)}%`,
          },
        ]
      : []),
    {
      label: "Hourly total",
      value: formatPriceHourly(totalHourly),
      valueTitle: `${formatPrice(totalMonthly)}/mo estimated`,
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
            VPS services
          </div>
          <Link
            to="/vps"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            Manage all
            <ArrowUpRight aria-hidden="true" className="size-3" />
          </Link>
        </header>

        {rows.length === 0 ? (
          <Empty className="border-0 py-8 lg:min-h-0 lg:flex-1">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                  <Server className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>No instances yet</EmptyTitle>
              <EmptyDescription>
                Deploy your first VPS to attach live metrics to this pane.
              </EmptyDescription>
            </EmptyHeader>
            {canCreateVps ? (
              <EmptyContent>
                <Button size="sm" onClick={() => navigate("/vps")}>
                  <Plus className="mr-2 size-4" />
                  Deploy VPS
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {rows.map((instance) => {
              const cpu = liveCpuPercent(instance);
              const ramLabel =
                instance.memory != null && instance.memory > 0
                  ? formatGigabytes(instance.memory)
                  : "—";
              return (
                <DashboardServiceCard
                  key={instance.id}
                  to={`/vps/${instance.id}`}
                  icon={<Server />}
                  title={instance.name}
                  subtitle={`${instance.plan || "Unassigned"} · ${(instance.location || "Unknown region").toUpperCase()}${instance.ip ? ` · ${instance.ip}` : ""}`}
                  status={
                    <Badge variant={statusBadgeVariant(instance.status)} size="sm">
                      {instance.status}
                    </Badge>
                  }
                  remaining={
                    <Badge variant="outline" size="sm" className="font-normal">
                      Hourly from wallet
                    </Badge>
                  }
                  metrics={
                    <div className="grid grid-cols-2 gap-3">
                      <LiveMetricBar
                        label={
                          instance.cpuCount > 0
                            ? `CPU (${instance.cpuCount})`
                            : "CPU"
                        }
                        percent={cpu}
                        fallback="No sample"
                      />
                      <LiveMetricBar
                        label="RAM"
                        percent={instance.memoryPercent}
                        fallback={ramLabel}
                      />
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
