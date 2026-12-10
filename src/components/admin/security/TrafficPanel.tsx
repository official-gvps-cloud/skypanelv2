import { Badge } from "@/components/ui/badge";
import type { RateLimitMetrics } from "@/components/admin/rate-limit-monitoring/types";
import { SecurityWorkspaceFrame } from "@/components/admin/security/SecurityWorkspaceFrame";

interface TrafficPanelProps {
  metrics: RateLimitMetrics | null;
}

export function TrafficPanel({ metrics }: TrafficPanelProps) {
  const violators = metrics?.topViolatingIPs ?? [];
  const endpoints = metrics?.topViolatingEndpoints ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SecurityWorkspaceFrame
        title="Top violators"
        description="Recent sources that exceeded rate limits in the current observation window."
      >
        <div className="divide-y divide-border">
          {violators.length === 0 ? (
            <p className="px-4 py-8 text-sm text-muted-foreground">No recent rate-limit violations.</p>
          ) : (
            violators.map((entry) => (
              <div
                key={`${entry.identifier}-${entry.ip}`}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm text-foreground">{entry.userEmail ?? entry.ip}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.userType} · {entry.ip}
                  </p>
                </div>
                <Badge variant="outline" className="shrink-0">
                  {entry.violations} hits
                </Badge>
              </div>
            ))
          )}
        </div>
      </SecurityWorkspaceFrame>

      <SecurityWorkspaceFrame
        title="Endpoint pressure"
        description="Routes generating the most rate-limit violations."
      >
        <div className="divide-y divide-border">
          {endpoints.length === 0 ? (
            <p className="px-4 py-8 text-sm text-muted-foreground">No endpoint pressure detected.</p>
          ) : (
            endpoints.map((entry) => (
              <div
                key={entry.endpoint}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <span className="min-w-0 truncate font-mono text-sm text-foreground">{entry.endpoint}</span>
                <Badge variant="outline" className="shrink-0">
                  {entry.violations} hits
                </Badge>
              </div>
            ))
          )}
        </div>
      </SecurityWorkspaceFrame>
    </div>
  );
}
