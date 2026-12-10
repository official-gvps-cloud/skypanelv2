import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Bot, Copy, Check, FileText, Key, RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Status, type StatusProps } from "@/components/ui/status";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "@/components/shared/stat-card";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { apiClient } from "@/lib/api";
import { hostingTrialDaysLeft, isUnconvertedHostingTrial, useHostingBilling } from "@/hooks/useHosting";
import { classifyHostingCard } from "@/lib/hostingSubscriptionStatus";
import { useHostingFirstBackup } from "@/lib/hostingTabs";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type StatusVariant = StatusProps["variant"];

function serviceStatusVariant(status?: string): StatusVariant {
  const value = (status ?? "").toLowerCase();
  if (["active", "running", "online"].includes(value)) return "success";
  if (["cancelled", "canceled", "terminated", "deleted", "ended"].includes(value)) return "offline";
  if (["suspended", "error", "failed", "disabled"].includes(value)) return "error";
  if (["provisioning", "creating", "deploying"].includes(value)) return "provisioning";
  if (["pending"].includes(value)) return "pending";
  return "stopped";
}

function StatTile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">{label}</p>
      <div className="mt-1.5 text-sm text-foreground">{children}</div>
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.short(`${label} copied to clipboard`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  return (
    <Button variant="ghost" size="sm" onClick={handleCopy} className="h-6 px-2">
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
    </Button>
  );
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function truncateId(value: string | null | undefined): string {
  if (!value) return "—";
  if (value.length <= 16) return value;
  return `${value.slice(0, 8)}…${value.slice(-8)}`;
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || typeof bytes === "undefined") return "—";
  const value = Number(bytes);
  if (!Number.isFinite(value)) return "—";
  if (value <= 0) return "0 B";
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(2)} KB`;
  return `${value} B`;
}

function formatPercent(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value}%` : "—";
}

function formatCount(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "—";
}

interface OverviewTabProps {
  service: Record<string, any>;
  readOnly?: boolean;
  showOpenclawNotice?: boolean;
  onServiceRefresh?: () => Promise<void> | void;
}

interface PendingServiceRequest {
  id: string;
  kind: string;
  status: string;
}

const EMPTY_PENDING_REQUESTS: PendingServiceRequest[] = [];

export default function OverviewTab({
  service,
  readOnly = false,
  showOpenclawNotice = false,
  onServiceRefresh,
}: OverviewTabProps) {
  const { formatPrice, formatLedger } = useMoneyFormat();
  const [bandwidth, setBandwidth] = useState<Record<string, any> | null>(null);
  const [bandwidthLoading, setBandwidthLoading] = useState(false);
  const [bandwidthError, setBandwidthError] = useState<string | null>(null);
  const [website, setWebsite] = useState<Record<string, any> | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [convertingTrial, setConvertingTrial] = useState(false);
  const [pendingRequests, setPendingRequests] = useState<PendingServiceRequest[]>(EMPTY_PENDING_REQUESTS);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [queueing, setQueueing] = useState(false);
  const inTrial = isUnconvertedHostingTrial(service);
  const isResellerPlan = service?.is_reseller_plan === true;
  const trialDaysLeft = hostingTrialDaysLeft(service?.trial_ends_at);
  const { data: billingData, isLoading: billingLoading, refetch: refetchBilling } = useHostingBilling(service?.id || "");
  const { hasFirstBackup, firstBackupLoading } = useHostingFirstBackup(service?.id);
  const showSshLockNotice = !readOnly && Boolean(service?.id) && !firstBackupLoading && !hasFirstBackup;

  const loadBandwidth = useCallback(async (refreshCache = false) => {
    if (!service?.id || !service.enhance_subscription_id) {
      setBandwidth(null);
      return;
    }

    setBandwidthLoading(true);
    setBandwidthError(null);
    try {
      const path = `/hosting/services/${service.id}/bandwidth${refreshCache ? "?refreshCache=true" : ""}`;
      const data = await apiClient.get<{ bandwidth: Record<string, any> | null }>(path);
      setBandwidth(data.bandwidth ?? null);
    } catch (error) {
      console.error("Failed to fetch bandwidth:", error);
      setBandwidthError(error instanceof Error ? error.message : "Failed to load bandwidth");
    } finally {
      setBandwidthLoading(false);
    }
  }, [service?.id, service?.enhance_subscription_id]);

  useEffect(() => {
    if (!service?.id) {
      setBandwidth(null);
      setWebsite(null);
      return;
    }

    loadBandwidth();

    if (service.enhance_website_id) {
      apiClient.get<Record<string, any>>(`/hosting/web/${service.id}/website`)
        .then(data => setWebsite(data))
        .catch(console.error);
    }
  }, [loadBandwidth, service?.id, service?.enhance_website_id]);

  useEffect(() => {
    if (!service?.id) {
      setPendingRequests(EMPTY_PENDING_REQUESTS);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const payload = await apiClient.get<{ requests?: PendingServiceRequest[] }>(
          `/hosting/services/${service.id}/service-requests?status=pending`,
        );
        if (cancelled) return;
        setPendingRequests(
          Array.isArray(payload.requests) ? payload.requests : EMPTY_PENDING_REQUESTS,
        );
      } catch {
        if (!cancelled) setPendingRequests(EMPTY_PENDING_REQUESTS);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [service?.id]);

  const pendingList = useMemo(() => pendingRequests, [pendingRequests]);
  const pendingCancellation = pendingList.some((row) => row.kind === "cancellation");

  const status = service.status || "unknown";
  const classified = classifyHostingCard(service);
  const billing = billingData?.billing;
  const planResources = service.plan_features?.resources && typeof service.plan_features.resources === "object"
    ? service.plan_features.resources
    : {};

  const primaryIp = website?.serverIps?.find((ip: any) => ip.isPrimary)?.ip
    || website?.serverIps?.[0]?.ip
    || service.primary_ip
    || "—";

  const websiteStatus = website?.isSuspended || website?.suspendedBy
    ? "suspended"
    : website?.status || service.website_status || status;

  const resellerResourceFields = [
    { key: "customers", label: "Customer Accounts" },
    { key: "websites", label: "Websites" },
    { key: "addonDomains", label: "Addon Domains" },
    { key: "subdomains", label: "Subdomains" },
    { key: "domainAliases", label: "Domain Aliases" },
    { key: "mailboxes", label: "Mailboxes" },
    { key: "mysqlDbs", label: "MySQL/MariaDB Databases" },
    { key: "postgresqlDbs", label: "PostgreSQL Databases" },
    { key: "ftpUsers", label: "FTP Users" },
  ]
    .map((resource) => ({
      ...resource,
      value: planResources?.[resource.key],
    }))
    .filter((resource) => resource.value);

  const formatResourceLimit = (resource: any) => {
    const total = resource?.total;
    if (total === null || typeof total === "undefined") return "Unlimited";
    const parsed = Number(total);
    return Number.isFinite(parsed) ? parsed.toLocaleString() : "—";
  };

  const monthlyTransferBytes = bandwidth?.monthlyTransferBytes ?? bandwidth?.used ?? null;
  const transferQuotaBytes = bandwidth?.transferQuotaBytes ?? bandwidth?.limit ?? null;
  const transferUnlimited = bandwidth?.transferUnlimited ?? transferQuotaBytes === null;
  const transferTrackedUsageBytes = bandwidth?.transferTrackedUsageBytes ?? null;
  const bandwidthPercentage = bandwidth?.percentage ?? null;
  const metricsMonthToDate = bandwidth?.metricsMonthToDate ?? null;

  const hasBandwidth = transferQuotaBytes != null && transferQuotaBytes > 0 && monthlyTransferBytes != null;
  const bandwidthValue = hasBandwidth ? Math.max(0, Math.min(100, bandwidthPercentage ?? 0)) : 0;

  const identityFields = [
    { label: "Service Type", value: service.service_type || "—" },
    { label: "Domain", value: service.domain || "—" },
    {
      label: "Website Status",
      value: (
        <Status
          size="sm"
          variant={serviceStatusVariant(String(classified.isEnded ? classified.label : websiteStatus))}
          label={classified.isEnded ? classified.label : String(websiteStatus)}
        />
      ),
    },
    { label: "Last Billed Date", value: formatDate(service.last_billed_at) },
    {
      label: "Subscription ID",
      value: service.enhance_subscription_id ? (
        <span className="inline-flex items-center gap-1">
          {truncateId(service.enhance_subscription_id)}
          <CopyButton
            value={service.enhance_subscription_id}
            label="Subscription ID"
          />
        </span>
      ) : (
        "—"
      ),
    },
    {
      label: "Website ID",
      value: service.enhance_website_id ? (
        <span className="inline-flex items-center gap-1">
          {truncateId(service.enhance_website_id)}
          <CopyButton
            value={service.enhance_website_id}
            label="Website ID"
          />
        </span>
      ) : (
        "—"
      ),
    },
    { label: "Primary IP", value: primaryIp },
    { label: "Created At", value: formatDate(service.created_at) },
  ];

  const billingStatusVariant =
    billing?.paymentStatus === "past_due"
      ? "destructive"
      : billing?.paymentStatus === "due"
        ? "secondary"
        : "default";

  const handleConvertTrial = async () => {
    if (!service?.id) return;
    setConvertingTrial(true);
    try {
      const work = apiClient.post(`/hosting/services/${service.id}/convert-trial`);
      toast.promise(work, {
        loading: "Charging wallet…",
        success: "Trial converted — hosting is now paid",
        error: (e: any) => e?.message || "Failed to convert trial",
      });
      await work;
      await refetchBilling();
      await onServiceRefresh?.();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setConvertingTrial(false);
    }
  };

  const handleGenerateHostingInvoice = async () => {
    if (!service?.id) return;
    setInvoiceLoading(true);
    try {
      const response = await apiClient.post<{ invoiceId: string }>(
        "/invoices/from-hosting-cycles",
        { subscriptionId: service.id }
      );
      await refetchBilling();
      toast.short("Hosting invoice generated");
      if (response.invoiceId) {
        window.location.href = `/billing/invoice/${response.invoiceId}`;
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to generate invoice");
    } finally {
      setInvoiceLoading(false);
    }
  };

  const submitCancellationRequest = async () => {
    if (!service?.id) return;
    setQueueing(true);
    try {
      await apiClient.post(`/hosting/services/${service.id}/service-requests`, {
        kind: "cancellation",
        payload: {
          source: "customer",
          note: cancelNote.trim() || undefined,
        },
      });
      toast.successDescribed(
        "Cancellation requested",
        "Staff will review this. Instant cancel on the hosting list still ends the plan immediately if you need that.",
      );
      setCancelOpen(false);
      setCancelNote("");
      setPendingRequests((prev) => [
        ...prev,
        { id: `local-${Date.now()}`, kind: "cancellation", status: "pending" },
      ]);
    } catch (error: any) {
      toast.errorDescribed(
        "Failed to queue cancellation request",
        error?.message || "Unknown error",
      );
    } finally {
      setQueueing(false);
    }
  };

  const kpiStats: React.ComponentProps<typeof StatCard>[] = [
    {
      title: "Status",
      value: classified.label,
      context: classified.errorReason
        ? classified.errorReason
        : website?.pendingBackup
        ? "A backup is currently running."
        : website?.suspendedBy
          ? "Suspended by operator."
          : service?.plan_name
            ? `Plan: ${service.plan_name}`
            : "Live subscription state",
    },
    {
      title: "Plan",
      value: service?.plan_name || "—",
      context: service?.service_type ? `Service type: ${service.service_type}` : "Subscription plan",
    },
    {
      title: "Transfer (Month)",
      value: bandwidthLoading ? "…" : formatBytes(monthlyTransferBytes),
      context: transferUnlimited
        ? "Unlimited transfer"
        : transferQuotaBytes != null
          ? `Limit: ${formatBytes(transferQuotaBytes)}`
          : "Current-cycle bandwidth",
    },
    {
      title: inTrial ? "Trial Ends" : "Next Renewal",
      value: classified.showRunway
        ? formatDate(
            inTrial
              ? service?.trial_ends_at
              : (billing?.nextBillingAt ?? service?.next_billing_at ?? null)
          )
        : "—",
      context: !classified.showRunway
        ? classified.isEnded
          ? "Ended subscriptions are not billed"
          : classified.errorReason ?? "No upcoming renewal"
        : inTrial
        ? trialDaysLeft == null
          ? "Pay to continue or cancel before the trial ends"
          : `${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left`
        : billing?.renewalAmount != null
          ? `Renews at ${formatPrice(Number(billing.renewalAmount))}`
          : "Upcoming billing date",
    },
  ];

  return (
    <div className="space-y-6">
      {showOpenclawNotice && (
        <Alert variant="info">
          <Bot aria-hidden="true" />
          <AlertTitle>OpenClaw is installing</AlertTitle>
          <AlertDescription>
            Chat unlocks on Apps → Manage OpenClaw when Enhance reports the app as installed. If it does not appear right away, wait — the OpenClaw app install can take up to 5 minutes to complete.
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="xs" asChild>
              <Link to={`/hosting/${service.id}/apps`}>Open Apps</Link>
            </Button>
          </AlertAction>
        </Alert>
      )}
      {showSshLockNotice && (
        <Alert variant="info">
          <Key aria-hidden="true" />
          <AlertTitle>SSH is locked until the first backup</AlertTitle>
          <AlertDescription>
            SSH access is hidden from this panel until at least one backup has completed. Create a backup or wait for the first automatic snapshot, then SSH will appear under Access.
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="xs" asChild>
              <Link to={`/hosting/${service.id}/backups`}>Open Backups</Link>
            </Button>
          </AlertAction>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiStats.map((stat) => (
          <StatCard key={String(stat.title)} {...stat} />
        ))}
      </div>

      <TerminalPanel title="Subscription Identity" prompt="$">
        <div className="border-b border-border/80 bg-muted/15 px-4 py-1.5 text-[11px] font-mono uppercase tracking-[0.12em] text-muted-foreground">
          identity / lifecycle
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 p-4 sm:grid-cols-2">
          {identityFields.map((field) => (
            <div key={field.label} className="flex items-baseline justify-between gap-3 border-b border-border/40 pb-2 sm:border-b-0 sm:pb-0">
              <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground shrink-0">
                {field.label}
              </dt>
              <dd className="text-sm text-foreground break-all text-right min-w-0">{field.value}</dd>
            </div>
          ))}
        </dl>
      </TerminalPanel>

      <TerminalPanel title="Hosting Billing" prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            billing / renewals
          </p>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {inTrial && (
                <Button
                  size="sm"
                  onClick={handleConvertTrial}
                  disabled={convertingTrial}
                >
                  {convertingTrial ? "Charging..." : "Pay to continue"}
                </Button>
              )}
              <Button
                size="sm"
                onClick={handleGenerateHostingInvoice}
                disabled={invoiceLoading || billingLoading || !billing?.cycles?.length}
              >
                <FileText className="mr-1.5 h-3 w-3" />
                {invoiceLoading ? "Generating..." : "Generate Invoice"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={queueing || pendingCancellation}
                onClick={() => setCancelOpen(true)}
              >
                {pendingCancellation ? "Cancellation requested" : "Request cancellation"}
              </Button>
            </div>
          )}
        </div>
        <div className="space-y-4 p-4">
          {billingLoading ? (
            <div className="text-sm text-muted-foreground">Loading hosting billing...</div>
          ) : billing ? (
            <>
              {inTrial && (
                <Alert variant="info">
                  <AlertDescription>
                    {trialDaysLeft == null
                      ? "This plan is on a free trial. Pay to continue or cancel before the trial ends."
                      : `This plan is on a free trial with ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left. Pay to continue or cancel before the trial ends.`}
                  </AlertDescription>
                </Alert>
              )}
              {billing.paymentStatus === "past_due" && (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertDescription>
                    Billing is past due{billing.latestFailureReason ? `: ${billing.latestFailureReason}` : "."}
                  </AlertDescription>
                </Alert>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatTile label="Payment Status">
                  <Badge variant={billingStatusVariant as any}>
                    {billing.paymentStatus.replace("_", " ")}
                  </Badge>
                </StatTile>
                <StatTile label="Renewal Amount">
                  {formatPrice(Number(billing.renewalAmount))}
                </StatTile>
                <StatTile label="Next Renewal">
                  {formatDate(billing.nextBillingAt)}
                </StatTile>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-medium">Recent Billing Events</h3>
                {billing.cycles.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No hosting billing cycles recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {billing.cycles.slice(0, 5).map((cycle) => (
                      <div
                        key={cycle.id}
                        className="flex flex-col gap-2 rounded-md border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="font-medium">
                            {cycle.cycle_type} cycle · {formatLedger(Number(cycle.amount))}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {formatDate(cycle.period_start)} to {formatDate(cycle.period_end)}
                            {cycle.failure_reason ? ` · ${cycle.failure_reason}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={cycle.status === "failed" ? "destructive" : "secondary"}>
                            {cycle.status}
                          </Badge>
                          {cycle.invoice_id && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary dark:border-primary/50 dark:hover:bg-primary/15"
                              onClick={() => { window.location.href = `/billing/invoice/${cycle.invoice_id}`; }}
                            >
                              Invoice
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {billing.refunds.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium">Refund Credits</h3>
                  <div className="space-y-2">
                    {billing.refunds.slice(0, 3).map((refund) => (
                      <div key={refund.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                        <div>
                          <div className="font-medium">{formatLedger(Number(refund.amount))}</div>
                          <div className="text-xs text-muted-foreground">{refund.reason}</div>
                        </div>
                        <Badge variant="secondary">{refund.status}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Hosting billing details are unavailable.</p>
          )}
        </div>
      </TerminalPanel>

      {readOnly && resellerResourceFields.length > 0 && (
        <TerminalPanel title="Package Resources" prompt="$">
          <div className="border-b border-border/80 bg-muted/15 px-4 py-1.5 text-[11px] font-mono uppercase tracking-[0.12em] text-muted-foreground">
            reseller package limits
          </div>
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {resellerResourceFields.map((resource) => (
              <StatTile key={resource.key} label={resource.label}>
                {formatResourceLimit(resource.value)}
              </StatTile>
            ))}
          </div>
        </TerminalPanel>
      )}

      {/* Bandwidth Card */}
      {service?.enhance_subscription_id && (
        <TerminalPanel title="Bandwidth" prompt="$">
          <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              bandwidth / usage
            </p>
            {!readOnly && (
              <Button
                size="sm"
                onClick={() => loadBandwidth(true)}
                disabled={bandwidthLoading}
              >
                <RefreshCw className={`mr-1.5 h-3 w-3 ${bandwidthLoading ? "animate-spin" : ""}`} />
                Refresh Usage
              </Button>
            )}
          </div>
          <div className="p-4">
            {bandwidthLoading && (
              <p className="text-sm text-muted-foreground">Loading bandwidth...</p>
            )}
            {bandwidthError && (
              <p className="text-sm text-destructive">{bandwidthError}</p>
            )}
            {!bandwidthLoading && !bandwidthError && !bandwidth && (
              <p className="text-sm text-muted-foreground">No bandwidth data available</p>
            )}
            {!bandwidthLoading && !bandwidthError && bandwidth && (
              <div className="space-y-4">
                {/* Progress bar (no text inside the bar → cannot overlap) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-mono text-muted-foreground">
                      used
                      <span className="ml-2 text-foreground tabular-nums">
                        {formatBytes(monthlyTransferBytes)}
                      </span>
                    </span>
                    <span className="font-mono text-muted-foreground">
                      <span className="text-foreground tabular-nums">
                        {transferUnlimited ? "Unlimited" : formatBytes(transferQuotaBytes)}
                      </span>
                      <span className="ml-2">limit</span>
                    </span>
                  </div>
                  <Progress
                    value={bandwidthValue}
                    aria-label="Bandwidth used this billing period"
                    className="h-2"
                  />
                  <div className="flex items-center justify-end text-xs font-mono text-muted-foreground">
                    {formatPercent(bandwidthPercentage)}
                  </div>
                </div>

                {/* Detail tiles */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <StatTile label="Monthly Transfer Used">{formatBytes(monthlyTransferBytes)}</StatTile>
                  <StatTile label="Plan Transfer Limit">{transferUnlimited ? "Unlimited" : formatBytes(transferQuotaBytes)}</StatTile>
                  <StatTile label="Quota Usage">{formatPercent(bandwidthPercentage)}</StatTile>
                  {transferTrackedUsageBytes != null && (
                    <StatTile label="Tracked Transfer Usage">{formatBytes(transferTrackedUsageBytes)}</StatTile>
                  )}
                </div>

                <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
                  <p>{bandwidth.billingPeriod?.label ?? "Current calendar month"} · {bandwidth.cacheNote}</p>
                  {isResellerPlan && <p className="mt-1">{bandwidth.resellerNote}</p>}
                  {bandwidth.refreshRequested && <p className="mt-1 text-foreground">Usage refresh requested — figures will update shortly.</p>}
                </div>

                {metricsMonthToDate && (
                  <div className="space-y-3 rounded-lg border border-border p-4">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">Website traffic month-to-date</h4>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(metricsMonthToDate.start)} to {formatDate(metricsMonthToDate.end)}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <StatTile label="Received">{formatBytes(metricsMonthToDate.bytesReceived)}</StatTile>
                      <StatTile label="Sent">{formatBytes(metricsMonthToDate.bytesSent)}</StatTile>
                      <StatTile label="Combined Traffic">{formatBytes(metricsMonthToDate.totalBytes)}</StatTile>
                      <StatTile label="Total Hits">{formatCount(metricsMonthToDate.totalHits)}</StatTile>
                      <StatTile label="Unique Hits">{formatCount(metricsMonthToDate.uniqueHits)}</StatTile>
                      <StatTile label="Bot Hits">{formatCount(metricsMonthToDate.botHits)}</StatTile>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      The most recent data point may still be updating.
                    </p>
                  </div>
                )}

                {bandwidth.metricsError && (
                  <p className="text-xs text-muted-foreground">Website traffic metrics unavailable: {bandwidth.metricsError}</p>
                )}
              </div>
            )}
          </div>
        </TerminalPanel>
      )}

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Request cancellation?</AlertDialogTitle>
            <AlertDialogDescription>
              This queues a staff review. The hosting plan keeps running until an admin completes the request. The hosting list still has instant cancel with a prorated refund.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="hosting-cancel-note">Note (optional)</Label>
            <Textarea
              id="hosting-cancel-note"
              value={cancelNote}
              onChange={(event) => setCancelNote(event.target.value)}
              placeholder="Why you want this plan cancelled"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={queueing}>Keep plan</AlertDialogCancel>
            <AlertDialogAction disabled={queueing} onClick={() => void submitCancellationRequest()}>
              Queue cancellation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
