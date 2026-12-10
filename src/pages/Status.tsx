import React, { useState, useEffect, useMemo } from "react";
import { motion, type Variants } from "framer-motion";
import {
  AlertTriangle,
  RefreshCw,
  AlertCircle,
  Clock,
  Activity,
  ChevronDown,
  ChevronUp,
  Wrench,
  Shield,
  Sparkles,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import MarketingPageShell from "@/components/MarketingPageShell";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import { BRAND_NAME } from "@/lib/brand";
import { VPSInfrastructureCard } from "@/components/VPSInfrastructureCard";
import { PlatformInfrastructureCard } from "@/components/PlatformInfrastructureCard";
import { StatusHistoryCard } from "@/components/status/StatusHistoryCard";
import { useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";

/* ─── Animation Variants ─────────────────────────────────────────── */

const revealItem: Variants = {
  hidden: { opacity: 0, y: 22 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
};

/* ─── Types ──────────────────────────────────────────────────────── */

type ServiceStatus = "operational" | "degraded" | "outage" | "maintenance";

interface ServiceComponent {
  name: string;
  status: ServiceStatus;
  icon: React.ComponentType<{ className?: string }>;
  instances?: number;
  description: string;
  availability?: number;
  statusHistory?: Array<{
    day: string;
    status: string;
    downtimeDuration: number;
  }>;
}

interface IncidentUpdate {
  time: string;
  message: string;
  status: ServiceStatus;
}

interface Incident {
  id: string;
  title: string;
  status: ServiceStatus;
  startTime: string;
  updates: IncidentUpdate[];
}

interface BetterStackMonitor {
  id: string;
  name: string;
  status: "operational" | "degraded" | "downtime" | "maintenance";
  availability: number;
  statusHistory: Array<{
    day: string;
    status: string;
    downtimeDuration: number;
  }>;
}

interface BetterStackIncident {
  id: string;
  name: string;
  url: string;
  cause: string | null;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  status: "started" | "acknowledged" | "resolved";
  regions: string[];
}

interface BetterStackStatusUpdate {
  id: string;
  author: string | null;
  status: string;
  message: string;
  createdAt: string;
}

interface BetterStackStatusReport {
  id: string;
  title: string;
  reportType: "manual" | "automatic" | "maintenance";
  startsAt: string;
  endsAt: string | null;
  aggregateState: "operational" | "degraded" | "downtime" | "maintenance";
  affectedResources: Array<{
    statusPageResourceId: string;
    status: string;
  }>;
  statusUpdates: BetterStackStatusUpdate[];
}

const VPS_MONITOR_NAME_PATTERN = /\b(vps|linode|compute|server|ssh|egress)\b/i;

/* ─── Component ──────────────────────────────────────────────────── */

export default function Status() {
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;
  const { data: platformProductStatus } = usePlatformStatus();
  const platformEnabled = platformProductStatus?.enabled === true;
  const [services, setServices] = useState<ServiceComponent[]>([]);
  const [activeIncidents, setActiveIncidents] = useState<Incident[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>(() =>
    new Date().toLocaleTimeString(),
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Better Stack state
  const [, setBsMonitors] = useState<BetterStackMonitor[]>([]);
  const [bsActiveIncidents, setBsActiveIncidents] = useState<
    BetterStackIncident[]
  >([]);
  const [bsIncidentsHistory, setBsIncidentsHistory] = useState<
    BetterStackIncident[]
  >([]);
  const [bsStatusReports, setBsStatusReports] = useState<
    BetterStackStatusReport[]
  >([]);
  const [bsConfigured, setBsConfigured] = useState(false);
  const [bsCachedAt, setBsCachedAt] = useState<string | null>(null);
  const [bsStale, setBsStale] = useState(false);
  const [expandedIncident, setExpandedIncident] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const visibleServices = useMemo(() => {
    if (vpsEnabled) return services;
    return services.filter((service) => !VPS_MONITOR_NAME_PATTERN.test(service.name));
  }, [services, vpsEnabled]);

  const fetchLiveData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      setServices([]);
      setActiveIncidents([]);
      setLastUpdated(new Date().toLocaleTimeString());

      try {
        const uptimeData = await apiClient.get<{ success?: boolean; configured?: boolean; monitors?: BetterStackMonitor[]; activeIncidents?: any[]; incidentsHistory?: any[]; statusReports?: any[]; cachedAt?: string | null; stale?: boolean }>('/health/uptime');

        if (uptimeData.success && uptimeData.configured) {
          setBsConfigured(true);
          setBsMonitors(uptimeData.monitors ?? []);
          setBsActiveIncidents(uptimeData.activeIncidents ?? []);
          setBsIncidentsHistory(uptimeData.incidentsHistory ?? []);
          setBsStatusReports(uptimeData.statusReports ?? []);
          setBsCachedAt(uptimeData.cachedAt);
          setBsStale(uptimeData.stale ?? false);

          const monitors = uptimeData.monitors ?? [];
          if (monitors.length > 0) {
            const monitorServices: ServiceComponent[] = monitors.map(
              (monitor: BetterStackMonitor) => ({
                name: monitor.name,
                status: monitor.status as ServiceStatus,
                icon: Shield,
                description: `${getAvailabilityLabel(monitor.availability)} availability`,
                availability: monitor.availability,
                statusHistory: monitor.statusHistory,
              }),
            );
            setServices(monitorServices);
          }
        } else {
          setBsConfigured(false);
        }
      } catch (err) {
        console.warn("Failed to fetch Better Stack data:", err);
        setBsConfigured(false);
      }
    } catch (err) {
      console.error("Failed to fetch live data:", err);
      setError(
        err instanceof Error ? err.message : "Failed to fetch live data",
      );

      setServices([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchLiveData();
    setIsRefreshing(false);
  };

  const getStatusLabel = (status: ServiceStatus) => {
    switch (status) {
      case "operational":
        return "Operational";
      case "degraded":
        return "Degraded Performance";
      case "outage":
        return "Major Outage";
      case "maintenance":
        return "Scheduled Maintenance";
      default:
        return "Unknown";
    }
  };

  const getStatusBadge = (status: ServiceStatus) => {
    const variants = {
      operational: "default",
      degraded: "secondary",
      outage: "destructive",
      maintenance: "outline",
    };

    return (
      <Badge variant={variants[status] as any}>{getStatusLabel(status)}</Badge>
    );
  };

  const getAvailabilityLabel = (avail: number) => {
    return (avail * 100).toFixed(2) + "%";
  };

  const formatDuration = (seconds: number) => {
    if (seconds < 60) return `${Math.round(seconds)}s`;
    if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
    return `${Math.round(seconds / 86400)}d`;
  };

  const getReportTypeIcon = (type: string) => {
    switch (type) {
      case "maintenance":
        return <Wrench className="h-4 w-4 text-blue-500" />;
      case "automatic":
        return <AlertTriangle className="h-4 w-4 text-orange-500" />;
      default:
        return <AlertCircle className="h-4 w-4 text-yellow-500" />;
    }
  };

  const getReportTypeLabel = (type: string) => {
    switch (type) {
      case "maintenance":
        return "Scheduled Maintenance";
      case "automatic":
        return "Auto-detected Incident";
      default:
        return "Reported Incident";
    }
  };

  return (
    <MarketingPageShell background="aurora">
        <section className="relative overflow-hidden border-b border-border/40 pt-[var(--topbar-height,5rem)]">
          <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
            </div>
          <div className="home-orb home-orb--1" aria-hidden="true" />
          <div className="home-orb home-orb--2" aria-hidden="true" />
          <div className="home-orb home-orb--3" aria-hidden="true" />
          <div className="home-grid-mask absolute inset-0 z-[1]" aria-hidden="true" />

          <div className="relative z-[2] mx-auto max-w-7xl px-4 pb-20 pt-24 sm:px-6 lg:px-8 lg:pb-24 lg:pt-28">
            <motion.div
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65 }}
              className="space-y-8"
            >
              <MarketingHero
                eyebrow={
                  <Badge
                    variant="outline"
                    className="home-shimmer-badge w-fit border-primary/30 bg-primary/5 px-4 py-1.5 text-primary"
                  >
                    <Sparkles className="mr-2 h-3.5 w-3.5" />
                    Live platform health
                  </Badge>
                }
                title={`${BRAND_NAME} status`}
                subtitle={
                  vpsEnabled && platformEnabled
                    ? "Real-time availability for VPS, App Platform, networking, and supporting systems. Data refreshes automatically every few minutes and whenever you request an update."
                    : vpsEnabled
                      ? "Real-time availability for VPS, networking, and supporting systems. Data refreshes automatically every few minutes and whenever you request an update."
                      : platformEnabled
                        ? "Real-time availability for App Platform, networking, and supporting systems. Data refreshes automatically every few minutes and whenever you request an update."
                        : "Real-time availability for networking and supporting systems. Data refreshes automatically every few minutes and whenever you request an update."
                }
              />
            </motion.div>
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="space-y-16">
              {/* Error Banner */}
              {error && (
                <motion.div variants={revealItem}>
                  <Card className="border-orange-500/50 bg-orange-50 dark:bg-orange-950/20 home-gradient-border-top border-primary/25">
                    <CardContent className="p-6">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-orange-500 mt-0.5" />
                        <div>
                          <h3 className="font-medium text-orange-800 dark:text-orange-200">
                            Data Loading Issue
                          </h3>
                          <p className="text-sm text-orange-700 dark:text-orange-300 mt-1">
                            {error}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              )}

              {/* Active Incidents */}
              {activeIncidents.length > 0 && (
                <motion.div variants={revealItem}>
                  <section className="space-y-4">
                    <h2 className="text-2xl font-semibold">Active incidents</h2>
                    <div className="space-y-4">
                      {activeIncidents.map((incident) => (
                        <Card
                          key={incident.id}
                          className="home-feature-card border-orange-500/30"
                        >
                          <CardHeader>
                            <div className="flex items-start justify-between">
                              <div>
                                <CardTitle>{incident.title}</CardTitle>
                                <CardDescription className="mt-2">
                                  Started:{" "}
                                  {new Date(
                                    incident.startTime,
                                  ).toLocaleString()}
                                </CardDescription>
                              </div>
                              {getStatusBadge(incident.status)}
                            </div>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-3">
                              {incident.updates.map((update, idx) => (
                                <div key={idx} className="flex gap-3 text-sm">
                                  <div className="flex-shrink-0 text-muted-foreground">
                                    {update.time}
                                  </div>
                                  <div className="flex-grow">
                                    {update.message}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </section>
                </motion.div>
              )}

              {/* Better Stack — Active Incidents & Status Reports */}
              {bsConfigured &&
                (bsActiveIncidents.length > 0 ||
                  bsStatusReports.filter(
                    (r) => r.aggregateState !== "operational",
                  ).length > 0) && (
                  <motion.div variants={revealItem}>
                    <section className="space-y-4">
                      <div className="flex items-center gap-3">
                        <Activity className="h-5 w-5 text-orange-500" />
                        <h2 className="text-2xl font-semibold">
                          Active Incidents
                        </h2>
                        <Badge variant="destructive" className="ml-auto">
                          {bsActiveIncidents.length +
                            bsStatusReports.filter(
                              (r) => r.aggregateState !== "operational",
                            ).length}{" "}
                          active
                        </Badge>
                      </div>
                      <div className="space-y-4">
                        {bsActiveIncidents.map((incident) => (
                          <Card
                            key={incident.id}
                            className="home-feature-card border-orange-500/30"
                          >
                            <CardHeader>
                              <div className="flex items-start justify-between gap-4">
                                <div className="flex-1 min-w-0">
                                  <CardTitle className="flex items-center gap-2">
                                    <AlertTriangle className="h-4 w-4 text-orange-500 flex-shrink-0" />
                                    <span className="truncate">
                                      {incident.name}
                                    </span>
                                  </CardTitle>
                                  <CardDescription className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                                    <span>
                                      Started:{" "}
                                      {new Date(
                                        incident.startedAt,
                                      ).toLocaleString()}
                                    </span>
                                    {incident.cause && (
                                      <span className="text-orange-600 dark:text-orange-400">
                                        Cause: {incident.cause}
                                      </span>
                                    )}
                                    {incident.regions.length > 0 && (
                                      <span>
                                        Regions:{" "}
                                        {incident.regions
                                          .join(", ")
                                          .toUpperCase()}
                                      </span>
                                    )}
                                  </CardDescription>
                                </div>
                                <Badge
                                  variant={
                                    incident.status === "acknowledged"
                                      ? "secondary"
                                      : "destructive"
                                  }
                                >
                                  {incident.status === "acknowledged"
                                    ? "Acknowledged"
                                    : "Investigating"}
                                </Badge>
                              </div>
                            </CardHeader>
                          </Card>
                        ))}

                        {bsStatusReports
                          .filter((r) => r.aggregateState !== "operational")
                          .map((report) => (
                            <Card
                              key={report.id}
                              className={`home-feature-card ${
                                report.reportType === "maintenance"
                                  ? "border-blue-500/30"
                                  : "border-orange-500/30"
                              }`}
                            >
                              <CardHeader>
                                <div className="flex items-start justify-between gap-4">
                                  <div className="flex-1 min-w-0">
                                    <CardTitle className="flex items-center gap-2">
                                      {getReportTypeIcon(report.reportType)}
                                      <span className="truncate">
                                        {report.title}
                                      </span>
                                    </CardTitle>
                                    <CardDescription className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                                      <span>
                                        {report.endsAt
                                          ? `${new Date(
                                              report.startsAt,
                                            ).toLocaleString()} — ${new Date(
                                              report.endsAt,
                                            ).toLocaleString()}`
                                          : `Started: ${new Date(
                                              report.startsAt,
                                            ).toLocaleString()}`}
                                      </span>
                                      <Badge
                                        variant="outline"
                                        className="text-xs"
                                      >
                                        {getReportTypeLabel(report.reportType)}
                                      </Badge>
                                    </CardDescription>
                                  </div>
                                  <Badge
                                    variant={
                                      report.aggregateState === "downtime"
                                        ? "destructive"
                                        : report.aggregateState ===
                                            "maintenance"
                                          ? "outline"
                                          : "secondary"
                                    }
                                  >
                                    {report.aggregateState === "downtime"
                                      ? "Downtime"
                                      : report.aggregateState === "degraded"
                                        ? "Degraded"
                                        : report.aggregateState ===
                                            "maintenance"
                                          ? "Maintenance"
                                          : "Operational"}
                                  </Badge>
                                </div>
                              </CardHeader>
                              {report.statusUpdates.length > 0 && (
                                <CardContent>
                                  <div
                                    className="cursor-pointer flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
                                    onClick={() =>
                                      setExpandedIncident(
                                        expandedIncident === report.id
                                          ? null
                                          : report.id,
                                      )
                                    }
                                  >
                                    {expandedIncident === report.id ? (
                                      <ChevronUp className="h-4 w-4" />
                                    ) : (
                                      <ChevronDown className="h-4 w-4" />
                                    )}
                                    {report.statusUpdates.length} update
                                    {report.statusUpdates.length !== 1
                                      ? "s"
                                      : ""}
                                  </div>
                                  {expandedIncident === report.id && (
                                    <div className="mt-3 space-y-3 border-l-2 border-muted pl-4">
                                      {report.statusUpdates.map((update) => (
                                        <div
                                          key={update.id}
                                          className="relative"
                                        >
                                          <div className="absolute -left-[1.35rem] top-1.5 h-2 w-2 rounded-full bg-muted-foreground" />
                                          <div className="text-xs text-muted-foreground mb-1">
                                            {new Date(
                                              update.createdAt,
                                            ).toLocaleString()}
                                            {update.author &&
                                              ` · ${update.author}`}
                                          </div>
                                          <div className="text-sm">
                                            {update.message || update.status}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </CardContent>
                              )}
                            </Card>
                          ))}
                      </div>
                    </section>
                  </motion.div>
                )}

              {/* Better Stack — Incident History */}
              {bsConfigured && bsIncidentsHistory.length > 0 && (
                <motion.div variants={revealItem}>
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <Clock className="h-5 w-5 text-muted-foreground" />
                        <h2 className="text-2xl font-semibold">
                          Incident History
                        </h2>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setShowHistory(!showHistory)}
                        className="h-8"
                      >
                        {showHistory ? (
                          <>
                            <ChevronUp className="mr-2 h-3.5 w-3.5" />
                            Hide History
                          </>
                        ) : (
                          <>
                            <ChevronDown className="mr-2 h-3.5 w-3.5" />
                            Show{" "}
                            {
                              bsIncidentsHistory.filter((i) => i.resolvedAt)
                                .length
                            }{" "}
                            Past Incidents
                          </>
                        )}
                      </Button>
                    </div>
                    {showHistory && (
                      <Card className="home-feature-card shadow-sm border-primary/25">
                        <CardContent className="divide-y">
                          {bsIncidentsHistory
                            .filter((i) => i.resolvedAt)
                            .sort(
                              (a, b) =>
                                new Date(b.startedAt).getTime() -
                                new Date(a.startedAt).getTime(),
                            )
                            .slice(0, 20)
                            .map((incident) => {
                              const start = new Date(incident.startedAt);
                              const end = new Date(incident.resolvedAt!);
                              const durationMs =
                                end.getTime() - start.getTime();
                              return (
                                <div
                                  key={incident.id}
                                  className="flex flex-col gap-2 py-4 md:flex-row md:items-center md:justify-between"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className="h-3 w-3 rounded-full flex-shrink-0 bg-green-500"
                                      title="Resolved"
                                    />
                                    <div className="min-w-0">
                                      <h3 className="font-medium truncate text-sm">
                                        {incident.name}
                                      </h3>
                                      <p className="text-xs text-muted-foreground">
                                        {start.toLocaleDateString()} ·{" "}
                                        {start.toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}{" "}
                                        –{" "}
                                        {end.toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-3 text-sm">
                                    {incident.cause && (
                                      <span
                                        className="text-muted-foreground truncate max-w-[200px]"
                                        title={incident.cause}
                                      >
                                        {incident.cause}
                                      </span>
                                    )}
                                    <Badge
                                      variant="secondary"
                                      className="text-xs whitespace-nowrap"
                                    >
                                      {formatDuration(durationMs / 1000)}
                                    </Badge>
                                  </div>
                                </div>
                              );
                            })}
                        </CardContent>
                      </Card>
                    )}
                  </section>
                </motion.div>
              )}

              {/* Service Components */}
              <motion.div variants={revealItem}>
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-4">
                      <h2 className="text-2xl font-semibold">Service components</h2>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleRefresh}
                        disabled={isRefreshing}
                        className="h-8 px-3"
                      >
                        <RefreshCw
                          className={`mr-2 h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                        />
                        Refresh
                      </Button>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs uppercase tracking-wide text-muted-foreground">
                        <span>Last updated {lastUpdated}</span>
                        {bsConfigured && bsCachedAt && (
                          <>
                            <Separator orientation="vertical" className="h-3" />
                            <span className="text-muted-foreground">
                              Uptime data{" "}
                              {bsStale
                                ? "(refreshing...)"
                                : `cached ${new Date(bsCachedAt).toLocaleTimeString()}`}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <Badge variant="secondary">
                      Monitoring every 60 seconds
                    </Badge>
                  </div>

                  {/* VPS Infrastructure — expandable card, top of section */}
                  {(vpsEnabled || platformEnabled) && (
                    <Card className="home-feature-card shadow-sm border-primary/25">
                      <CardContent className="divide-y">
                        {vpsEnabled && <VPSInfrastructureCard />}
                        {platformEnabled && <PlatformInfrastructureCard />}
                      </CardContent>
                    </Card>
                  )}

                  {/* Better Stack monitors — @7ovr/status-3 90-day uptime grid */}
                  <StatusHistoryCard
                    services={visibleServices}
                    isLoading={isLoading}
                  />
                </section>
              </motion.div>

              {/* About this page */}
              <motion.div variants={revealItem}>
                <Card className="home-gradient-border-top home-glass-panel border-primary/25">
                  <CardContent className="space-y-4 px-6 py-8">
                    <h3 className="text-lg font-semibold text-foreground">
                      About this page
                    </h3>
                    <p className="text-sm text-muted-foreground leading-6">
                      {bsConfigured
                        ? "Service availability is monitored every 60 seconds via Better Stack probes from multiple global regions. Incidents are reported automatically and supplemented with manual updates from our operations team."
                        : "Monitoring updates every 60 seconds using probes from multiple regions. Major incidents trigger real-time notifications for customers subscribed to alerts."}{" "}
                      For historical reports or compliance requests, contact our
                      support team.
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs uppercase tracking-wide text-muted-foreground/80">
                      <Badge variant="secondary">Real-time metrics</Badge>
                      <Badge variant="secondary">Multi-region checks</Badge>
                      <Badge variant="secondary">Transparent history</Badge>
                      {bsConfigured && (
                        <Badge variant="secondary">Better Stack</Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            </div>
          </div>
</section>
    </MarketingPageShell>
  );
}
