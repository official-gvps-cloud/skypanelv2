import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePlatformServers, usePlatformStatus } from "@/hooks/usePlatform";
import { Button } from "@/components/ui/button";
import { PageHero } from "@/components/layouts/PageHero";
import { StatCard } from "@/components/shared/stat-card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import { Container, Plus } from "lucide-react";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { soonestIso } from "@/lib/serviceRunway";
import { AppServersTable } from "@/components/AppServers/AppServersTable";
import {
  AppServersToolbar,
  DEFAULT_APP_SERVER_FILTERS,
  type AppServerListFilterState,
} from "@/components/AppServers/AppServersToolbar";

export default function AppServers() {
  const navigate = useNavigate();
  const { formatPrice } = useMoneyFormat();
  const { data: status } = usePlatformStatus();
  const { data, isLoading, isError, refetch } = usePlatformServers();
  const servers = data?.servers ?? [];
  const [filters, setFilters] = useState<AppServerListFilterState>(DEFAULT_APP_SERVER_FILTERS);

  const ready = servers.filter((s) => s.status === "ready" && !s.cancel_at_period_end).length;
  const monthly = servers
    .filter((s) => !s.cancel_at_period_end)
    .reduce((sum, s) => sum + (parseFloat(String(s.price_monthly)) || 0), 0);
  const soonestPeriod = soonestIso(
    servers
      .filter((s) => s.status !== "destroyed" && !s.cancel_at_period_end)
      .map((s) => s.period_end),
  );

  const filtered = useMemo(() => {
    return servers.filter((server) => {
      if (filters.statusFilter !== "all") {
        const match = server.status === filters.statusFilter;
        if (filters.statusOperator === "is_not" ? match : !match) return false;
      }
      const q = filters.searchTerm.trim().toLowerCase();
      if (!q) return true;
      const hay = `${server.label} ${server.rdns_hostname || ""} ${server.ipv4 || ""} ${server.plan_name || ""}`.toLowerCase();
      const hit = hay.includes(q);
      if (filters.searchOperator === "not_contains") return !hit;
      if (filters.searchOperator === "starts_with") {
        return [server.label, server.rdns_hostname, server.ipv4].some((v) => String(v || "").toLowerCase().startsWith(q));
      }
      if (filters.searchOperator === "is") {
        return [server.label, server.rdns_hostname, server.ipv4].some((v) => String(v || "").toLowerCase() === q);
      }
      return hit;
    });
  }, [servers, filters]);

  return (
    <div className="space-y-6">
      <PageHero
        description="Dedicated Docker hosts billed monthly from your main wallet. After a server is ready, install apps from its Applications tab."
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Container className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard title="Servers" value={String(servers.length)} context="Dedicated app servers on this organization" />
        <StatCard title="Ready" value={String(ready)} context="Agent enrolled and accepting deploys" />
        <StatCard title="Monthly" value={formatPrice(monthly)} context={
          soonestPeriod ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              Next period
              <CycleRemaining iso={soonestPeriod} />
            </span>
          ) : (
            "Prepaid sticker across live servers"
          )
        } />
      </div>
      <AppServersToolbar
        filters={filters}
        onFiltersChange={setFilters}
        onCreate={() => navigate("/app-platform/new")}
      />
      {isLoading ? (
        <div className="rounded-lg space-y-2 ring-1 ring-foreground/10 border-l-2 border-l-primary/40 bg-card p-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : isError ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Container className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>Could not load App Platform servers</EmptyTitle>
            <EmptyDescription>
              The server list request failed. This is not an empty organization.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => void refetch()}>
              Retry
            </Button>
          </EmptyContent>
        </Empty>
      ) : servers.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Container className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No App Platform servers</EmptyTitle>
            <EmptyDescription>
              {status?.enabled
                ? "Purchase a dedicated Docker server to deploy apps."
                : "App Platform is not enabled for this panel."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => navigate("/app-platform/new")}>
              <Plus className="mr-2 h-4 w-4" />
              Create server
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <AppServersTable servers={filtered} onOpen={(id) => navigate(`/app-platform/${id}/overview`)} />
      )}
    </div>
  );
}
