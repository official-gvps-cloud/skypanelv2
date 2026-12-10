import { Link } from "react-router-dom";
import { ExternalLink, Globe, Server, CreditCard } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { isUnconvertedHostingTrial } from "@/hooks/useHosting";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { classifyHostingCard } from "@/lib/hostingSubscriptionStatus";
import type { HostingService } from "./HostingServicesTable";

interface HostingServiceExpansionProps {
  service: HostingService;
}

function DetailItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5 min-w-0">
      <p className="text-muted-foreground text-[11px] uppercase tracking-wider font-semibold">{label}</p>
      <div className="text-foreground text-sm font-medium truncate">{children}</div>
    </div>
  );
}

export function HostingServiceExpansion({ service }: HostingServiceExpansionProps) {
  const { formatPrice } = useMoneyFormat();
  const isActive = service.status === "active";
  const isResellerPlan = service.is_reseller_plan === true;
  const inTrial = isUnconvertedHostingTrial(service);
  const classified = classifyHostingCard(service);

  const renderStatus = () => {
    switch (classified.kind) {
      case "active":
        return <Status variant="running" label={classified.label} showPing size="sm" />;
      case "suspended":
        return <Status variant="stopped" label={classified.label} size="sm" />;
      case "error":
        return <Status variant="error" label={classified.label} size="sm" />;
      case "provisioning":
        return <Status variant="provisioning" label={classified.label} animated size="sm" />;
      case "cancelled":
        return <Status variant="offline" label={classified.label} size="sm" />;
      default:
        return <Status variant="stopped" label={classified.label} size="sm" />;
    }
  };

  return (
    <div className="bg-muted/30 border-y border-border/40 p-4 sm:p-5 space-y-4">
      {/* Executive Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/40">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20 shrink-0">
            <Globe className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="font-semibold text-sm text-foreground truncate">
                {service.domain ?? `Subscription ${service.id.slice(0, 8)}`}
              </h4>
              {isResellerPlan && <Badge variant="secondary" className="text-xs">Reseller</Badge>}
              {inTrial && <Badge variant="secondary" className="text-xs">Trial</Badge>}
            </div>
            <div className="mt-0.5">{renderStatus()}</div>
          </div>
        </div>

        {isActive && (
          <Button size="sm" variant="default" asChild className="shrink-0">
            <Link to={`/hosting/${service.id}`}>
              {isResellerPlan ? "View Summary" : "Manage Subscription"}
              <ExternalLink className="size-3.5 ml-1.5" />
            </Link>
          </Button>
        )}
      </div>

      {/* 2-Column Grouped Details */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Infrastructure Specs Card */}
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-border/30">
            <Server className="size-3.5 text-primary" />
            <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Hosting Infrastructure
            </h5>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <DetailItem label="Plan">
              {service.plan_name ?? <span className="text-muted-foreground italic font-normal">Unknown</span>}
            </DetailItem>
            <DetailItem label="Service Type">
              {service.service_type ?? "—"}
            </DetailItem>
            <DetailItem label="Primary IP">
              {service.primary_ip ? (
                <code className="font-mono text-xs bg-muted/60 px-2 py-0.5 rounded border border-border/40 text-foreground">
                  {service.primary_ip}
                </code>
              ) : (
                "—"
              )}
            </DetailItem>
            <DetailItem label="Enhance Plan ID">
              {service.enhance_plan_id ? (
                <code className="font-mono text-xs bg-muted/60 px-2 py-0.5 rounded border border-border/40 text-foreground">
                  {service.enhance_plan_id}
                </code>
              ) : (
                "—"
              )}
            </DetailItem>
          </div>
        </div>

        {/* Billing & Lifecycle Card */}
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-border/30">
            <CreditCard className="size-3.5 text-primary" />
            <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Billing & Lifecycle
            </h5>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <DetailItem label="Monthly Price">
              {service.price_monthly != null
                ? formatPrice(parseFloat(String(service.price_monthly)) || 0)
                : "—"}
            </DetailItem>
            <DetailItem label={inTrial ? "Trial Ends" : "Next Billing"}>
              <div className="space-y-1">
                {classified.showRunway ? (
                  <>
                    <CycleRemaining
                      iso={inTrial ? service.trial_ends_at : service.next_billing_at}
                      prefix={inTrial ? "Trial" : undefined}
                    />
                    {(inTrial ? service.trial_ends_at : service.next_billing_at)
                      ? new Date((inTrial ? service.trial_ends_at : service.next_billing_at) as string).toLocaleDateString()
                      : "—"}
                  </>
                ) : classified.errorReason ? (
                  <span className="text-destructive font-normal">{classified.errorReason}</span>
                ) : (
                  "—"
                )}
              </div>
            </DetailItem>
            <DetailItem label="Created">
              {new Date(service.created_at).toLocaleDateString()}
            </DetailItem>
            {service.cancelled_at && (
              <DetailItem label="Cancelled">
                {new Date(service.cancelled_at).toLocaleDateString()}
              </DetailItem>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
