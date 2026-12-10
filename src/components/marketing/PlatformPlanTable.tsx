/**
 * PlatformPlanTable — plan-as-column comparison for App Platform on /pricing.
 */

import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PricingComparisonMatrix,
  type PricingComparisonGroup,
  type PricingComparisonHeader,
} from "@/components/marketing/PricingComparisonMatrix";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import {
  formatTransferGb,
  platformDiskGb,
  platformMemoryGb,
  type PublicPlatformPlan,
} from "@/lib/publicPlatformPlan";

interface PlatformPlanTableProps {
  plans: PublicPlatformPlan[];
}

function pickHighlightedId(plans: PublicPlatformPlan[]): string | null {
  if (plans.length === 0) return null;
  const sorted = [...plans].sort(
    (a, b) => (Number(a.price_monthly) || 0) - (Number(b.price_monthly) || 0),
  );
  return sorted[Math.floor((sorted.length - 1) / 2)]?.id ?? null;
}

export function PlatformPlanTable({ plans }: PlatformPlanTableProps) {
  const { formatCatalogMonthly } = useMoneyFormat();
  const highlightedId = useMemo(() => pickHighlightedId(plans), [plans]);

  const headers = useMemo<PricingComparisonHeader[]>(
    () =>
      plans.map((plan) => ({
        id: plan.id,
        title: plan.name,
        highlighted: highlightedId === plan.id,
        badges: (
          <Badge variant="secondary" className="text-xs">
            Monthly prepaid
          </Badge>
        ),
        price: (
          <div>
            <span className="text-lg font-semibold">
              {formatCatalogMonthly(plan.price_monthly)}
            </span>
            <span className="text-muted-foreground">/mo</span>
          </div>
        ),
        cta: (
          <Button asChild size="sm" className="w-full">
            <Link to="/register">
              Get started
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        ),
      })),
    [plans, highlightedId, formatCatalogMonthly],
  );

  const groups = useMemo<PricingComparisonGroup[]>(() => {
    const spec = (label: string, key: string, valueFor: (plan: PublicPlatformPlan) => string | null) => ({
      key,
      label,
      cells: plans.map((plan) => {
        const value = valueFor(plan);
        if (!value) return { type: "absent" as const };
        return { type: "text" as const, value };
      }),
    });

    return [
      {
        id: "compute",
        label: "Host",
        rows: [
          spec("vCPU", "vcpus", (plan) => (plan.vcpus > 0 ? String(plan.vcpus) : null)),
          spec("Memory", "memory", (plan) => {
            const gb = platformMemoryGb(plan);
            return gb > 0 ? `${gb} GB` : null;
          }),
          spec("Storage", "storage", (plan) => {
            const gb = platformDiskGb(plan);
            return gb > 0 ? `${gb} GB SSD` : null;
          }),
          spec("Transfer", "transfer", (plan) => {
            const formatted = formatTransferGb(plan.transfer_gb);
            return formatted === "—" ? null : formatted;
          }),
        ],
      },
      {
        id: "billing",
        label: "Billing",
        rows: [
          {
            key: "backups",
            label: "Backups",
            cells: plans.map((plan) => {
              const price = Number(plan.backup_price_monthly) || 0;
              if (price <= 0) return { type: "text" as const, value: "Add-on" };
              return {
                type: "text" as const,
                value: `Add-on +${formatCatalogMonthly(price)}/mo`,
              };
            }),
          },
          {
            key: "prepaid",
            label: "Monthly prepaid",
            cells: plans.map(() => ({ type: "check" as const, included: true })),
          },
          {
            key: "cancel",
            label: "Cancel at period end",
            cells: plans.map(() => ({ type: "check" as const, included: true })),
          },
        ],
      },
    ];
  }, [plans, formatCatalogMonthly]);

  return (
    <PricingComparisonMatrix
      headers={headers}
      groups={groups}
      emptyMessage="No App Platform plans configured."
    />
  );
}
