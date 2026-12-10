import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useHostingServices, useHostingStatus, hostingKeys, isUnconvertedHostingTrial } from "@/hooks/useHosting";
import { classifyHostingCard, dedupeHostingServices } from "@/lib/hostingSubscriptionStatus";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/shared/stat-card";
import { PageHero } from "@/components/layouts/PageHero";
import { Badge } from "@/components/reui/badge";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  HostingServicesTable,
  type HostingService,
} from "@/components/Hosting/HostingServicesTable";
import {
  HostingListToolbar,
  HostingListFilterState,
  DEFAULT_HOSTING_LIST_FILTERS,
} from "@/components/Hosting/HostingListToolbar";
import { IconStack } from "@/components/shared/icon-stack";
import { Globe, Plus, ArrowRight, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { useQueryClient } from "@tanstack/react-query";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { soonestIso } from "@/lib/serviceRunway";

const EMPTY_HOSTING_SERVICES: HostingService[] = [];

export default function Hosting() {
  const { formatPrice } = useMoneyFormat();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: statusData } = useHostingStatus();
  const { data: servicesData, isLoading: servicesLoading } = useHostingServices();
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [filterState, setFilterState] = useState<HostingListFilterState>(
    DEFAULT_HOSTING_LIST_FILTERS
  );
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const services = useMemo(
    () => dedupeHostingServices(servicesData?.services ?? EMPTY_HOSTING_SERVICES),
    [servicesData?.services],
  );

  const filtered = useMemo(() => services.filter((service) => {
    const { statusFilter, statusOperator, searchTerm, searchOperator } = filterState;

    if (statusFilter !== "all") {
      const kind = classifyHostingCard(service).kind;
      const isMatch = kind === statusFilter;
      if (statusOperator === "is_not" ? isMatch : !isMatch) return false;
    }

    const q = searchTerm.trim().toLowerCase();
    if (q) {
      const domain = (service.domain ?? "").toLowerCase();
      const plan = (service.plan_name ?? "").toLowerCase();
      const ip = (service.primary_ip ?? "").toLowerCase();

      const testField = (field: string) => {
        switch (searchOperator) {
          case "not_contains":
            return !field.includes(q);
          case "starts_with":
            return field.startsWith(q);
          case "ends_with":
            return field.endsWith(q);
          case "is":
            return field === q;
          case "contains":
          default:
            return field.includes(q);
        }
      };

      if (searchOperator === "not_contains") {
        if (!testField(domain) || !testField(plan) || !testField(ip)) return false;
      } else {
        if (!testField(domain) && !testField(plan) && !testField(ip)) return false;
      }
    }

    return true;
  }), [filterState, services]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pageItems = useMemo(() => {
    const startIndex = (safePage - 1) * itemsPerPage;
    return filtered.slice(startIndex, startIndex + itemsPerPage);
  }, [filtered, itemsPerPage, safePage]);

  const activeServices = useMemo(
    () => services.filter((s) => classifyHostingCard(s).kind === "active"),
    [services],
  );
  const activeCount = activeServices.length;
  const totalMonthly = activeServices.reduce(
    (sum, s) => sum + (parseFloat(String(s.price_monthly)) || 0),
    0,
  );
  const soonestRenewal = soonestIso(
    activeServices.map((s) =>
      isUnconvertedHostingTrial(s) ? s.trial_ends_at : s.next_billing_at,
    ),
  );

  const handleCancel = async (id: string) => {
    setCancellingId(id);
    try {
      await apiClient.post(`/hosting/services/${id}/cancel`, {});
      toast.successDescribed("Hosting subscription cancelled", "A prorated refund for unused days has been credited to your wallet");
      await queryClient.invalidateQueries({ queryKey: hostingKeys.services() });
    } catch (error: any) {
      toast.errorDescribed("Failed to cancel subscription", error?.message || "Unknown error");
    } finally {
      setCancellingId(null);
    }
  };

  const handleSso = async () => {
    setSsoLoading(true);
    try {
      const data = await apiClient.post<{ url: string }>("/hosting/sso", {});
      if (data.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }
    } catch (error: any) {
      toast.errorDescribed("Failed to open hosting panel", error?.message || "Unknown error");
    } finally {
      setSsoLoading(false);
    }
  };

  const hero = (
    <PageHero
      description="Manage your high-performance web hosting instances, SSL certificates, and DNS settings."
      decoration={
        <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
          <Globe className="absolute right-10 top-10 h-32 w-32 rotate-12" />
        </div>
      }
    />
  );

  if (!statusData?.enabled) {
    return (
      <div className="space-y-6">
        {hero}
        <p className="text-muted-foreground">Web hosting is not currently available.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {hero}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Active Subscriptions"
          value={String(activeCount)}
          context={
            <Badge
              variant={activeCount > 0 ? "success-light" : "secondary"}
              className="font-normal"
            >
              <span className="tabular-nums font-medium">{activeCount}</span>
              {" "}
              active
            </Badge>
          }
        />
        <StatCard
          title="Monthly Spend"
          value={formatPrice(totalMonthly)}
          context={
            soonestRenewal ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                Next renewal
                <CycleRemaining iso={soonestRenewal} />
              </span>
            ) : (
              "Estimated total across active subscriptions"
            )
          }
        />
        <StatCard
          title="Filtered"
          value={String(filtered.length)}
          context={
            <>
              of{" "}
              <span className="text-foreground font-medium tabular-nums">
                {services.length}
              </span>{" "}
              subscription{services.length === 1 ? "" : "s"} shown
            </>
          }
        />
      </div>

      <HostingListToolbar
        filters={filterState}
        onFiltersChange={(next) => {
          setFilterState(next);
          setCurrentPage(1);
        }}
        onCreate={() => navigate("/hosting/store")}
        secondaryAction={
          activeCount > 0 ? (
            <Button variant="outline" size="sm" onClick={handleSso} disabled={ssoLoading}>
              {ssoLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ExternalLink className="mr-2 h-4 w-4" />
              )}
              Open Panel
            </Button>
          ) : null
        }
      />

      {servicesLoading ? (
        <div className="space-y-4">
          <div className="rounded-md border">
            <div className="border-b border-border bg-muted/30">
              <div className="flex items-center px-6 py-3">
                <Skeleton className="mr-8 h-3 w-32" />
                <Skeleton className="mr-6 h-3 w-24" />
                <Skeleton className="mr-4 h-3 w-20" />
                <Skeleton className="mr-4 h-3 w-28" />
                <Skeleton className="mr-4 h-3 w-24" />
                <Skeleton className="h-3 w-20" />
              </div>
            </div>
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center border-b border-border px-6 py-4 last:border-0">
                <Skeleton className="mr-8 h-3 w-32" />
                <Skeleton className="mr-6 h-3 w-24" />
                <Skeleton className="mr-4 h-5 w-16" />
                <Skeleton className="mr-4 h-3 w-28" />
                <Skeleton className="mr-4 h-3 w-24" />
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>
        </div>
      ) : services.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Globe className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No hosting subscriptions found</EmptyTitle>
            <EmptyDescription>
              Get started by purchasing your first hosting plan.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => navigate("/hosting/store")}>
              <Plus className="mr-2 h-4 w-4" />
              New Subscription
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </EmptyContent>
        </Empty>
      ) : filtered.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Globe className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No results found</EmptyTitle>
            <EmptyDescription>
              No subscriptions match your filters. Try adjusting your search terms.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <HostingServicesTable
          services={pageItems}
          totalFiltered={filtered.length}
          currentPage={safePage}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onCancel={handleCancel}
          cancellingId={cancellingId}
        />
      )}
    </div>
  );
}
