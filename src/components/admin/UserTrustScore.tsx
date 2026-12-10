import React from 'react';
import { Loader2, Shield } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

export interface TrustScorePayload {
  userId: string;
  score: number;
  inputs: {
    activeServicesCount: number;
    revenueToDate: number;
    accountAgeDays: number;
    recentTicketCount: number;
  };
  components: {
    activeServices: TrustScoreComponent;
    revenueToDate: TrustScoreComponent;
    accountAge: TrustScoreComponent;
    recentTicketLoad: TrustScoreComponent;
  };
}

interface TrustScoreComponent {
  points: number;
  maxPoints: number;
  fullAt: number;
  zeroAt?: number;
  windowDays?: number;
}

interface UserTrustScoreProps {
  data: TrustScorePayload | undefined;
  isLoading: boolean;
  error: unknown;
}

function scoreTone(score: number): string {
  if (score >= 80) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 50) return 'text-amber-600 dark:text-amber-400';
  return 'text-destructive';
}

function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function formatPoints(points: number, max: number): string {
  return `${points.toFixed(2)} / ${max} pts`;
}

export const UserTrustScore: React.FC<UserTrustScoreProps> = ({
  data,
  isLoading,
  error,
}) => {
  return (
    <div className="border bg-card p-6 border-l-2 border-l-primary/40">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            <Shield className="h-4 w-4" />
            Trust score
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            Operational 0–100 score from live org-scoped services, spend, age, and
            recent tickets. Not a fraud screen.
          </p>
        </div>
        {data && (
          <p className={cn('text-3xl font-bold tabular-nums', scoreTone(data.score))}>
            {data.score}
            <span className="ml-1 text-sm font-medium text-muted-foreground">/ 100</span>
          </p>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-6">
          <Loader2 className="h-4 w-4 animate-spin" />
          Computing trust score…
        </div>
      )}

      {!isLoading && error && (
        <p className="text-sm text-muted-foreground py-2">
          Unable to compute trust score. Existing account details are still shown.
        </p>
      )}

      {!isLoading && data && (
        <div className="space-y-4">
          <Progress value={data.score} className="h-2" />
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="border bg-muted/20 p-3">
              <dt className="text-xs text-muted-foreground">Active services</dt>
              <dd className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium tabular-nums">
                  {data.inputs.activeServicesCount}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPoints(
                    data.components.activeServices.points,
                    data.components.activeServices.maxPoints,
                  )}
                </span>
              </dd>
              <p className="text-[11px] text-muted-foreground mt-1">
                VPS (excl. App Platform backing) + active hosting + live App Platform.
                Full at {data.components.activeServices.fullAt}+.
              </p>
            </div>
            <div className="border bg-muted/20 p-3">
              <dt className="text-xs text-muted-foreground">Revenue to date</dt>
              <dd className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium tabular-nums">
                  {formatUsd(data.inputs.revenueToDate)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPoints(
                    data.components.revenueToDate.points,
                    data.components.revenueToDate.maxPoints,
                  )}
                </span>
              </dd>
              <p className="text-[11px] text-muted-foreground mt-1">
                Lifetime wallet spend. Full at {formatUsd(data.components.revenueToDate.fullAt)}.
              </p>
            </div>
            <div className="border bg-muted/20 p-3">
              <dt className="text-xs text-muted-foreground">Account age</dt>
              <dd className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium tabular-nums">
                  {data.inputs.accountAgeDays} days
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPoints(
                    data.components.accountAge.points,
                    data.components.accountAge.maxPoints,
                  )}
                </span>
              </dd>
              <p className="text-[11px] text-muted-foreground mt-1">
                Days since signup. Full at {data.components.accountAge.fullAt} days.
              </p>
            </div>
            <div className="border bg-muted/20 p-3">
              <dt className="text-xs text-muted-foreground">Recent ticket load</dt>
              <dd className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium tabular-nums">
                  {data.inputs.recentTicketCount}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPoints(
                    data.components.recentTicketLoad.points,
                    data.components.recentTicketLoad.maxPoints,
                  )}
                </span>
              </dd>
              <p className="text-[11px] text-muted-foreground mt-1">
                Tickets opened in the last {data.components.recentTicketLoad.windowDays} days.
                0 tickets = full points; {data.components.recentTicketLoad.zeroAt}+ = 0.
              </p>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
};
