// Adapted from @7ovr/status-3 (https://7ovr.com/r/status-3.json)
// Renders the 90-day uptime grid for Better Stack monitors on /status.
// Data-driven version of the demo block — no hardcoded services.

import { RefreshCw } from "lucide-react";

type ServiceStatus = "operational" | "degraded" | "outage" | "maintenance";

/** Three-way bucket the 7ovr grid can color. Anything not operational/degraded → outage. */
type DayStatus = "operational" | "degraded" | "outage";

interface StatusHistoryDay {
  /** Date string used in the tooltip, e.g. "2026-04-20". */
  day: string;
  /** Free-form from Better Stack: "operational" | "degraded" | "downtime" | "maintenance" | "not_monitored" | ... */
  status: string;
  /** Seconds of downtime that day (0 if none). */
  downtimeDuration: number;
}

export interface StatusHistoryService {
  name: string;
  status: ServiceStatus;
  /** 0–1 float; displayed as `${(avail * 100).toFixed(2)}%`. */
  availability?: number;
  statusHistory?: StatusHistoryDay[];
}

export interface StatusHistoryCardProps {
  services: StatusHistoryService[];
  isLoading?: boolean;
}

const dotColor: Record<DayStatus, string> = {
  operational: "bg-emerald-500",
  degraded: "bg-amber-500",
  outage: "bg-red-500",
};

const statusLabel: Record<DayStatus, string> = {
  operational: "Operational",
  degraded: "Degraded",
  outage: "Outage",
};

const legend: DayStatus[] = ["operational", "degraded", "outage"];

/** Bucket a free-form Better Stack day status into one of the three grid colors. */
function bucketDayStatus(raw: string): DayStatus {
  if (raw === "operational") return "operational";
  if (raw === "degraded") return "degraded";
  // downtime, maintenance, not_monitored, anything else → outage (red)
  return "outage";
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

function formatAvailability(avail?: number): string | null {
  if (avail === undefined || avail === null) return null;
  return `${(avail * 100).toFixed(2)}%`;
}

/**
 * Aggregate uptime across all services for the header subtitle.
 * Falls back to null when no service reports availability.
 */
function aggregateUptime(services: StatusHistoryService[]): string | null {
  const withAvail = services.filter(
    (s) => s.availability !== undefined && s.availability !== null,
  );
  if (withAvail.length === 0) return null;
  const avg =
    withAvail.reduce((sum, s) => sum + (s.availability as number), 0) /
    withAvail.length;
  return formatAvailability(avg);
}

export function StatusHistoryCard({
  services,
  isLoading = false,
}: StatusHistoryCardProps) {
  // Loading state — matches the previous inline spinner on /status.
  if (isLoading) {
    return (
      <div className="home-feature-card flex items-center justify-center rounded-xl border border-primary/25 py-12 shadow-sm">
        <div className="flex items-center gap-3">
          <RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" />
          <span className="text-muted-foreground">
            Loading service status...
          </span>
        </div>
      </div>
    );
  }

  // Empty state — no monitors configured. Render nothing (matches previous behavior).
  if (services.length === 0) return null;

  const aggregate = aggregateUptime(services);

  return (
    <section className="home-feature-card rounded-xl border border-primary/25 bg-card p-6 text-card-foreground shadow-sm">
      {/* Header: title + aggregate uptime + legend */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold tracking-tight">
            Service uptime
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {aggregate
              ? `${aggregate} uptime across all services over the last 90 days.`
              : "Daily status across all services over the last 90 days."}
          </p>
        </div>
        <ul className="flex flex-wrap items-center gap-4">
          {legend.map((status) => (
            <li
              key={status}
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <span
                className={`size-2 rounded-full ${dotColor[status]}`}
                aria-hidden="true"
              />
              {statusLabel[status]}
            </li>
          ))}
        </ul>
      </div>

      {/* Per-service rows */}
      <div className="flex flex-col gap-6">
        {services.map((service) => {
          const history = (service.statusHistory ?? []).slice(-90);
          const uptimeLabel = formatAvailability(service.availability);

          return (
            <div key={service.name} className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{service.name}</span>
                {uptimeLabel && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {uptimeLabel}
                  </span>
                )}
              </div>

              {history.length > 0 ? (
                <div
                  className="flex h-8 items-stretch gap-px"
                  aria-hidden="true"
                >
                  {history.map((day, i) => {
                    const bucketed = bucketDayStatus(day.status);
                    const downtime = formatDuration(day.downtimeDuration);
                    return (
                      <span key={i} className="group relative flex-1">
                        <span
                          className={`block h-full w-full rounded-[1px] ${dotColor[bucketed]} opacity-80 transition-opacity group-hover:opacity-100`}
                        />
                        <span
                          role="tooltip"
                          className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-52 -translate-x-1/2 flex-col gap-1.5 border border-border bg-popover p-3 text-left shadow-md group-hover:flex"
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-popover-foreground tabular-nums">
                              {day.day}
                            </span>
                            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span
                                className={`size-1.5 rounded-full ${dotColor[bucketed]}`}
                              />
                              {statusLabel[bucketed]}
                            </span>
                          </span>
                          {downtime && (
                            <span className="text-[11px] text-muted-foreground">
                              {downtime} downtime
                            </span>
                          )}
                        </span>
                      </span>
                    );
                  })}
                </div>
              ) : (
                // No history yet (newly added monitor) — keep the row height aligned.
                <div className="flex h-8 items-center text-xs text-muted-foreground">
                  No history yet
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer range labels */}
      <div className="mt-6 flex items-center justify-between text-xs text-muted-foreground">
        <span>90 Days Ago</span>
        <span>Today</span>
      </div>
    </section>
  );
}

export default StatusHistoryCard;
