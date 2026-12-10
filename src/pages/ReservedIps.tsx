import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Network, Plus, RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/reui/badge";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";
import { PageHero } from "@/components/layouts/PageHero";
import { StatCard } from "@/components/shared/stat-card";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  ReservedIpsListToolbar,
  DEFAULT_RESERVED_IPS_LIST_FILTERS,
  type ReservedIpsListFilterState,
} from "@/components/reserved-ips/ReservedIpsListToolbar";
import {
  ReservedIpsTable,
  type ReservedIpRow,
} from "@/components/reserved-ips/ReservedIpsTable";
import { RegionAccordionSelect } from "@/components/VPS/RegionAccordionSelect";
import { apiClient } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";

type ReservedIp = ReservedIpRow;

interface RegionOption {
  id: string;
  label: string;
  country?: string | null;
}

interface ListResponse {
  ips: ReservedIp[];
  pricing: { monthly: number; hourly: number };
  is_active: boolean;
}

/** Bound to a VPS or an App Platform server — i.e. not free for a new create. */
function isIpAssigned(ip: ReservedIp): boolean {
  return Boolean(ip.vps_instance_id || ip.platform_server_id);
}

function fmtMoneyFactory(
  formatPrice: (amount: number | null | undefined, options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }) => string,
) {
  return (n: number, digits = 4): string => {
    const amount = Number.isFinite(n) ? n : 0;
    return formatPrice(amount, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  };
}

const ReservedIpsPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { formatPrice } = useMoneyFormat();
  const fmtMoney = fmtMoneyFactory(formatPrice);
  const queryClient = useQueryClient();
  const [listFilters, setListFilters] = useState<ReservedIpsListFilterState>(
    DEFAULT_RESERVED_IPS_LIST_FILTERS,
  );
  const [reserveOpen, setReserveOpen] = useState(false);
  const [reserveRegion, setReserveRegion] = useState("");
  const [reserving, setReserving] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState<ReservedIp | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get("create") !== "1") {
      return;
    }

    setReserveOpen(true);
    searchParams.delete("create");
    const nextSearch = searchParams.toString();
    navigate(
      {
        pathname: "/reserved-ips",
        search: nextSearch ? `?${nextSearch}` : "",
      },
      { replace: true },
    );
  }, [location.search, navigate]);

  const listQuery = useQuery({
    queryKey: ["reserved-ips"],
    queryFn: () => apiClient.get<ListResponse>("/reserved-ips"),
  });

  const regionsQuery = useQuery({
    queryKey: ["reserved-ips-regions"],
    queryFn: () =>
      apiClient.get<{ regions: RegionOption[] }>("/reserved-ips/regions"),
  });

  const ips = listQuery.data?.ips || [];
  const pricing = listQuery.data?.pricing;
  const isActive = listQuery.data?.is_active !== false;
  const regions = useMemo(
    () => regionsQuery.data?.regions || [],
    [regionsQuery.data],
  );

  const regionLabel = useMemo(() => {
    const byId = new Map(regions.map((r) => [r.id, r.label]));
    return (regionId: string) => byId.get(regionId) ?? regionId;
  }, [regions]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["reserved-ips"] });
  };

  const filteredIps = useMemo(() => {
    const {
      searchTerm,
      searchOperator,
      assignmentFilter,
      assignmentOperator,
    } = listFilters;

    return ips.filter((ip) => {
      const isAssigned = isIpAssigned(ip);
      if (assignmentFilter !== "all") {
        const match =
          assignmentFilter === "assigned" ? isAssigned : !isAssigned;
        if (assignmentOperator === "is_not" ? match : !match) return false;
      }

      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;

      const address = (ip.address ?? "").toLowerCase();
      const region = `${ip.region ?? ""} ${regionLabel(ip.region ?? "")}`
        .trim()
        .toLowerCase();
      const vpsLabel = `${ip.vps_label ?? ""} ${ip.platform_server_label ?? ""}`
        .trim()
        .toLowerCase();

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
        return testField(address) && testField(region) && testField(vpsLabel);
      }
      return testField(address) || testField(region) || testField(vpsLabel);
    });
  }, [ips, listFilters, regionLabel]);

  const counts = useMemo(
    () => ({
      all: ips.length,
      assigned: ips.filter(isIpAssigned).length,
      available: ips.filter((ip) => !isIpAssigned(ip)).length,
    }),
    [ips],
  );

  const doReserve = async () => {
    if (!reserveRegion) {
      toast.error("Select a region");
      return;
    }
    setReserving(true);
    try {
      await apiClient.post("/reserved-ips", { region: reserveRegion });
      toast.success("Reserved IP created");
      setReserveOpen(false);
      setReserveRegion("");
      refresh();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to reserve IP";
      toast.error(message);
    } finally {
      setReserving(false);
    }
  };

  const doRelease = async () => {
    if (!releaseTarget) return;
    setBusy(true);
    try {
      await apiClient.delete(`/reserved-ips/${releaseTarget.id}`);
      toast.success("Reserved IP released");
      setReleaseTarget(null);
      refresh();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to release IP";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const heroDescription = `Hold static public IPv4 addresses on ${BRAND_NAME} and select one when creating a VPS in the same region. Billed hourly while reserved.`;

  const heroDecoration = (
    <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
      <Network className="absolute right-10 top-10 h-32 w-32 rotate-12" />
    </div>
  );

  // --- Loading / error states ---

  if (listQuery.isLoading && ips.length === 0) {
    return (
      <div className="space-y-6">
        <div className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-5 sm:p-6">
          <Skeleton className="mb-3 h-6 w-32" />
          <Skeleton className="mb-2 h-10 w-1/2" />
          <Skeleton className="h-5 w-2/3" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="border-l-2 border-l-primary/40">
              <CardContent className="flex flex-col gap-4">
                <Skeleton className="h-4 w-24" />
                <div className="space-y-2.5">
                  <Skeleton className="h-8 w-32" />
                  <Separator />
                  <Skeleton className="h-3 w-40" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="p-6">
            <Skeleton className="h-64 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (listQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHero description={heroDescription} decoration={heroDecoration} />
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Failed to load reserved IPs.{" "}
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={refresh}
            >
              <RefreshCw className="mr-1 h-3 w-3" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // --- Render ---

  return (
    <div className="space-y-6">
      <PageHero description={heroDescription} decoration={heroDecoration} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Reserved"
          value={String(counts.all)}
          context={
            <Badge
              variant={counts.assigned > 0 ? "success-light" : "secondary"}
              className="font-normal"
            >
              <span className="tabular-nums font-medium">
                {counts.assigned}
              </span>{" "}
              assigned
            </Badge>
          }
        />
        <StatCard
          title="Available"
          value={String(counts.available)}
          context="Ready to attach to a new VPS"
        />
        <StatCard
          title="Rate"
          value={pricing ? `${fmtMoney(pricing.monthly, 2)}/mo` : "—"}
          context={
            pricing ? (
              <>
                <span className="text-foreground font-medium tabular-nums">
                  {fmtMoney(pricing.hourly, 6)}
                </span>{" "}
                per reserved IP / hour
              </>
            ) : (
              "Pricing unavailable"
            )
          }
        />
      </div>

      {!isActive && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Reserved IP purchases are currently disabled. Existing reserved IPs
            continue to bill until released.
          </AlertDescription>
        </Alert>
      )}

      <ReservedIpsListToolbar
        filters={listFilters}
        onFiltersChange={setListFilters}
        onReserve={() => setReserveOpen(true)}
        reserveDisabled={!isActive}
      />

      {ips.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Network className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No reserved IPs yet</EmptyTitle>
            <EmptyDescription>
              Reserve a public IPv4 in an enabled region, then choose it when
              creating a new VPS in that region.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              size="sm"
              onClick={() => setReserveOpen(true)}
              disabled={!isActive}
            >
              <Plus className="mr-2 h-4 w-4" />
              Reserve IP
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ReservedIpsTable
          ips={filteredIps}
          isLoading={listQuery.isFetching}
          releasingIpId={busy ? releaseTarget?.id ?? null : null}
          regionLabel={regionLabel}
          onRelease={setReleaseTarget}
        />
      )}

      {/* Reserve dialog */}
      <Dialog open={reserveOpen} onOpenChange={setReserveOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Reserve public IPv4</DialogTitle>
            <DialogDescription>
              Choose an enabled region. Charged{" "}
              {pricing
                ? `${fmtMoney(pricing.monthly, 2)}/mo (${fmtMoney(pricing.hourly, 6)}/hr)`
                : "hourly"}{" "}
              while held. Select this address when creating a VPS in the same
              region.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div>
              <Label>Region</Label>
              <RegionAccordionSelect
                regions={regions}
                selectedRegion={reserveRegion}
                onSelect={setReserveRegion}
                loading={regionsQuery.isLoading}
                error={
                  regionsQuery.isError ? "Failed to load regions" : null
                }
                disabled={reserving}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setReserveOpen(false)}
              disabled={reserving}
            >
              Cancel
            </Button>
            <Button onClick={doReserve} disabled={reserving || !reserveRegion}>
              {reserving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Reserve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Release confirmation */}
      <ConfirmationDialog
        isOpen={Boolean(releaseTarget)}
        onClose={() => {
          if (!busy) setReleaseTarget(null);
        }}
        title={
          releaseTarget
            ? `Release reserved IP "${releaseTarget.address}"?`
            : "Release reserved IP?"
        }
        description={`Permanently release ${releaseTarget?.address ?? "this IP"} on ${BRAND_NAME}. Billing stops and the address cannot be recovered.`}
        confirmText={busy ? "Releasing..." : "Release"}
        variant="destructive"
        onConfirm={doRelease}
        isLoading={busy}
      />
    </div>
  );
};

export default ReservedIpsPage;
