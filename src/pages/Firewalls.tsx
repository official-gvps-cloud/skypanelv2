import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, RefreshCw, Shield } from "lucide-react";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
  FirewallsListToolbar,
  DEFAULT_FIREWALLS_LIST_FILTERS,
  type FirewallsListFilterState,
} from "@/components/firewalls/FirewallsListToolbar";
import { FirewallsTable } from "@/components/firewalls/FirewallsTable";
import { CreateFirewallDialog } from "@/components/firewalls/CreateFirewallDialog";
import { useOrgFirewalls, type OrgFirewall } from "@/hooks/useFirewalls";
import { collectInboundAcceptPorts, firewallHasAnyInboundPort } from "@/lib/firewallPorts";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { useVpsProductStatus } from "@/hooks/useHosting";
import { BRAND_NAME } from "@/lib/brand";

const Firewalls: React.FC = () => {
  const { data: vpsStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();
  const vpsEnabled = vpsStatus?.enabled === true;
  const platformEnabled = platformStatus?.enabled === true;
  const firewallsQuery = useOrgFirewalls(vpsEnabled || platformEnabled);
  const [listFilters, setListFilters] = useState<FirewallsListFilterState>(
    DEFAULT_FIREWALLS_LIST_FILTERS,
  );
  const [createOpen, setCreateOpen] = useState(false);

  const firewalls = firewallsQuery.data?.firewalls ?? [];

  const serverOptions = useMemo(() => {
    const byKey = new Map<string, { value: string; label: string }>();
    for (const fw of firewalls) {
      for (const d of fw.devices) {
        const key = `${d.type}:${d.serverId}`;
        if (!byKey.has(key) && d.serverLabel) {
          byKey.set(key, {
            value: key,
            label: `${d.serverLabel} (${d.type === "platform" ? "App Platform" : "VPS"})`,
          });
        }
      }
    }
    return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [firewalls]);

  const portOptions = useMemo(() => {
    const ports = new Set<number>();
    for (const fw of firewalls) {
      for (const p of collectInboundAcceptPorts(fw.rules)) ports.add(p);
    }
    return [...ports]
      .sort((a, b) => a - b)
      .map((p) => ({ value: String(p), label: String(p) }));
  }, [firewalls]);

  const filteredFirewalls = useMemo(() => {
    const {
      searchTerm,
      searchOperator,
      statusFilter,
      statusOperator,
      attachmentFilter,
      attachmentOperator,
      selectedServerFilters,
      serverOperator,
      selectedPortFilters,
      portOperator,
    } = listFilters;

    return firewalls.filter((fw) => {
      if (statusFilter !== "all") {
        const match = statusFilter === fw.status;
        if (statusOperator === "is_not" ? match : !match) return false;
      }

      const isAttached = !fw.unattached && fw.devices.length > 0;
      if (attachmentFilter !== "all") {
        const match = attachmentFilter === "attached" ? isAttached : !isAttached;
        if (attachmentOperator === "is_not" ? match : !match) return false;
      }

      if (selectedServerFilters.length > 0) {
        const deviceKeys = fw.devices.map((d) => `${d.type}:${d.serverId}`);
        const match = selectedServerFilters.some((k) => deviceKeys.includes(k));
        if (serverOperator === "is_not_any_of" ? match : !match) return false;
      }

      if (selectedPortFilters.length > 0) {
        const ports = selectedPortFilters.map(Number).filter(Number.isInteger);
        const match = firewallHasAnyInboundPort(fw, ports);
        if (portOperator === "is_not_any_of" ? match : !match) return false;
      }

      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      const label = fw.label.toLowerCase();
      const id = String(fw.id);
      const attached = fw.devices.map((d) => d.serverLabel).join(" ").toLowerCase();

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
        return testField(label) && testField(id) && testField(attached);
      }
      return testField(label) || testField(id) || testField(attached);
    });
  }, [firewalls, listFilters]);

  const counts = useMemo(() => {
    const enabled = firewalls.filter((fw) => fw.status === "enabled").length;
    const protectedCount = firewalls.reduce((sum, fw) => sum + fw.devices.length, 0);
    return { all: firewalls.length, enabled, protected: protectedCount };
  }, [firewalls]);

  const isLoading = firewallsQuery.isLoading;
  const isFetching = firewallsQuery.isFetching;
  const isError = firewallsQuery.isError;

  const heroDescription = `Manage Cloud Firewalls for your ${BRAND_NAME} VPS and App Platform servers.`;
  const heroDecoration = (
    <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
      <Shield className="absolute right-10 top-10 h-32 w-32 rotate-12" />
    </div>
  );

  const emptyCreateLinks = (() => {
    if (vpsEnabled && platformEnabled) {
      return (
        <>
          <Button asChild size="sm" variant="outline">
            <Link to="/vps">Go to VPS</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/app-platform">Go to App Platform</Link>
          </Button>
        </>
      );
    }
    if (platformEnabled) {
      return (
        <Button asChild size="sm" variant="outline">
          <Link to="/app-platform">Go to App Platform</Link>
        </Button>
      );
    }
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/vps">Go to VPS</Link>
      </Button>
    );
  })();

  if (isLoading && firewalls.length === 0) {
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

  if (isError) {
    return (
      <div className="space-y-6">
        <PageHero description={heroDescription} decoration={heroDecoration} />
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            Failed to load firewalls.{" "}
            <Button
              variant="link"
              size="sm"
              className="px-0"
              onClick={() => void firewallsQuery.refetch()}
            >
              <RefreshCw className="mr-1 h-3 w-3" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHero description={heroDescription} decoration={heroDecoration} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Firewalls"
          value={String(counts.all)}
          context={
            <Badge
              variant={counts.enabled > 0 ? "success-light" : "secondary"}
              className="font-normal"
            >
              <span className="tabular-nums font-medium">{counts.enabled}</span>{" "}
              enabled
            </Badge>
          }
        />
        <StatCard
          title="Attached servers"
          value={String(counts.protected)}
          context="Across all firewalls"
        />
        <StatCard
          title="Shown"
          value={String(filteredFirewalls.length)}
          context="Matching the current filters"
        />
      </div>

      <FirewallsListToolbar
        filters={listFilters}
        onFiltersChange={setListFilters}
        onCreate={() => setCreateOpen(true)}
        serverOptions={serverOptions}
        portOptions={portOptions}
      />

      {firewalls.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <Shield className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No firewalls configured</EmptyTitle>
            <EmptyDescription>
              Create a Cloud Firewall with custom rules, then attach VPS or App Platform servers.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create firewall
            </Button>
            {emptyCreateLinks}
          </EmptyContent>
        </Empty>
      ) : (
        <FirewallsTable firewalls={filteredFirewalls as OrgFirewall[]} isLoading={isFetching} />
      )}

      <CreateFirewallDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        vpsEnabled={vpsEnabled}
        platformEnabled={platformEnabled}
      />
    </div>
  );
};

export default Firewalls;
