import { Activity, ExternalLink, GitBranch, Globe, Loader2, Server } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { cn } from "@/lib/utils";
import { isUnconvertedHostingTrial } from "@/hooks/useHosting";

export interface HostingHeroService {
  domain?: string | null;
  plan_name?: string | null;
  primary_ip?: string | null;
  next_billing_at?: string | null;
  trial_ends_at?: string | null;
  trial_converted_at?: string | null;
  status?: string | null;
}

export interface HostingHeroProps {
  service: HostingHeroService | null;
  statusVariant: React.ComponentProps<typeof Status>["variant"];
  isResellerPlan?: boolean;
  onOpenPanel?: () => void;
  panelLoading?: boolean;
  subscriptionId?: string;
  /** Present + pending state for the "make staging website live" action. */
  onPushLive?: () => void;
  pushLivePending?: boolean;
  className?: string;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function isStagingDomain(domain?: string | null): boolean {
  if (!domain) return false;
  const lower = domain.toLowerCase();
  return lower.includes(".staging.") || lower.includes(".preview.") || lower.includes(".cp.gvps.cloud");
}

export function HostingHero({
  service,
  statusVariant,
  isResellerPlan = false,
  onOpenPanel,
  panelLoading = false,
  subscriptionId,
  onPushLive,
  pushLivePending = false,
  className,
}: HostingHeroProps) {
  const rawDomain = service?.domain ?? "";
  const fallbackDomain = service?.plan_name ?? "Hosting Details";
  const showStagingWarning = isStagingDomain(rawDomain);
  const displayHeading = rawDomain && !showStagingWarning ? rawDomain : fallbackDomain;

  const showPanelButton = !isResellerPlan && Boolean(onOpenPanel);
  const statusLabel = service?.status ? String(service.status) : "Unknown";
  const ping = statusVariant === "success";
  const animated = statusVariant === "provisioning";
  const inTrial = isUnconvertedHostingTrial(service ?? {});

  return (
    <section
      className={cn(
        "rounded-lg border border-border border-l-2 border-l-primary/40 bg-card overflow-hidden",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-1.5">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-1 min-w-0 truncate">
          <span className="text-primary select-none" aria-hidden="true">
            ~
          </span>
          <span className="text-muted-foreground">/hosting/</span>
          <span className="text-foreground truncate">
            {subscriptionId ?? "—"}
          </span>
          <span className="text-primary select-none" aria-hidden="true">$</span>
          <span className="text-foreground">subscription --manage</span>
        </p>
        {showPanelButton && (
          <Button
            size="sm"
            onClick={onOpenPanel}
            disabled={panelLoading}
          >
            {panelLoading ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <ExternalLink className="mr-2 h-3.5 w-3.5" />
            )}
            Open Hosting Panel
          </Button>
        )}
      </header>

      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-3 min-w-0 w-full">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-primary/10 text-primary"
              aria-hidden="true"
            >
              {showStagingWarning ? (
                <Server className="h-5 w-5" />
              ) : (
                <Globe className="h-5 w-5" />
              )}
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
              {displayHeading}
            </h1>
          </div>

          {showStagingWarning && rawDomain && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-muted-foreground">
                Internal staging host hidden — using the plan name to keep the panel readable.
              </p>
              {onPushLive && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onPushLive}
                  disabled={pushLivePending}
                >
                  {pushLivePending ? (
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <GitBranch className="mr-2 h-3.5 w-3.5" />
                  )}
                  Make website live
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">status</span>
              <Status
                size="sm"
                variant={statusVariant}
                label={statusLabel}
                showPing={ping}
                animated={animated}
              />
            </span>
            {service?.plan_name && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-muted-foreground">plan</span>
                <span className="text-foreground">{service.plan_name}</span>
              </span>
            )}
            {service?.primary_ip && (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-muted-foreground">ip</span>
                <span className="text-foreground">{service.primary_ip}</span>
              </span>
            )}
            {inTrial && <Badge variant="secondary">Trial</Badge>}
            <span className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">{inTrial ? "trial ends" : "next bill"}</span>
              <span className="text-foreground">
                {formatDate((inTrial ? service?.trial_ends_at : service?.next_billing_at) ?? null)}
              </span>
            </span>
            {service?.domain && !showStagingWarning && (
              <span className="inline-flex items-center gap-1.5">
                <Activity className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                <span className="text-foreground break-all">{service.domain}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default HostingHero;
