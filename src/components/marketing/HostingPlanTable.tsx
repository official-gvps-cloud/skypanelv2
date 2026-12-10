/**
 * HostingPlanTable — plan-as-column comparison matrix for Enhance hosting.
 */

import { Link } from 'react-router-dom';
import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';

import type { HostingPlan } from '@/hooks/useHosting';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  PricingComparisonMatrix,
  type PricingComparisonHeader,
} from '@/components/marketing/PricingComparisonMatrix';
import {
  getHostingComparison,
  isResellerHostingPlan,
} from '@/lib/hostingPlanFeatures';
import { useMoneyFormat } from '@/hooks/useMoneyFormat';

interface HostingPlanTableProps {
  plans: HostingPlan[];
}

function planTypeLabel(plan: HostingPlan): string {
  return plan.features?.planType || plan.service_type || 'hosting';
}

export function HostingPlanTable({ plans }: HostingPlanTableProps) {
  const { formatCatalogMonthly } = useMoneyFormat();
  const comparison = useMemo(() => getHostingComparison(plans), [plans]);

  const headers = useMemo<PricingComparisonHeader[]>(
    () =>
      plans.map((plan) => {
        const trialDays = Number(plan.trial_days ?? 0) || 0;
        return {
          id: plan.id,
          title: plan.name,
          highlighted: comparison.highlightedPlanId === plan.id,
          badges: (
            <>
              <Badge variant="secondary" className="text-xs capitalize">
                {planTypeLabel(plan)}
              </Badge>
              {isResellerHostingPlan(plan) ? (
                <Badge variant="secondary" className="text-xs">
                  Reseller
                </Badge>
              ) : null}
              {trialDays > 0 ? (
                <Badge variant="outline" className="text-xs">
                  {trialDays}-day trial
                </Badge>
              ) : null}
            </>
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
        };
      }),
    [plans, comparison.highlightedPlanId, formatCatalogMonthly],
  );

  return (
    <PricingComparisonMatrix
      headers={headers}
      groups={comparison.groups}
      emptyMessage="No hosting plans configured."
    />
  );
}
