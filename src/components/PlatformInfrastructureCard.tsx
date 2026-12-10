import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Boxes, ChevronDown, ChevronUp } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Status } from "@/components/ui/status";
import { apiClient } from "@/lib/api";
import { APP_PLATFORM_NAME } from "@/lib/brand";
import { SERVER_STATUS } from "@/lib/platformStatus";

interface PlatformFleetStats {
  total: number;
  byStatus: {
    ready: number;
    provisioning: number;
    installing: number;
    degraded: number;
    stopped: number;
    suspended: number;
    migrating: number;
  };
}

interface PlatformStats {
  platform: PlatformFleetStats | null;
  lastUpdated: string;
}

const BREAKDOWN: Array<{
  key: keyof PlatformFleetStats["byStatus"];
  statusKey: keyof typeof SERVER_STATUS;
}> = [
  { key: "ready", statusKey: "ready" },
  { key: "provisioning", statusKey: "provisioning" },
  { key: "installing", statusKey: "installing" },
  { key: "degraded", statusKey: "degraded" },
  { key: "stopped", statusKey: "stopped" },
  { key: "suspended", statusKey: "suspended" },
  { key: "migrating", statusKey: "migrating" },
];

export function PlatformInfrastructureCard() {
  const [expanded, setExpanded] = useState(false);
  const { data, isLoading, isError, error } = useQuery<PlatformStats>({
    queryKey: ["platform-infrastructure-stats"],
    queryFn: async () => {
      const response = await apiClient.get("/health/stats");
      return response;
    },
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });

  const platform = data?.platform;
  const hasDegraded = platform && platform.byStatus.degraded > 0;
  const allStopped =
    platform &&
    platform.byStatus.stopped + platform.byStatus.suspended > 0 &&
    platform.byStatus.ready === 0;

  const getSummaryLabel = () => {
    if (isLoading) return "Loading...";
    if (isError) return "Error";
    if (!platform) return "Unknown";
    if (platform.total === 0) return "No servers";
    if (hasDegraded && platform.byStatus.ready === 0) return "All servers degraded";
    if (hasDegraded) return `${platform.byStatus.degraded} degraded`;
    if (allStopped) {
      return `${platform.byStatus.stopped + platform.byStatus.suspended} stopped`;
    }
    return `${platform.byStatus.ready} ready`;
  };

  const getStatusVariant = (): "running" | "stopped" | "error" | "loading" => {
    if (isLoading) return "loading";
    if (isError) return "error";
    if (!platform || platform.total === 0) return "stopped";
    if (hasDegraded) return "error";
    if (allStopped) return "stopped";
    return "running";
  };

  const statusVariant = getStatusVariant();

  return (
    <div className="py-0">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full flex-col gap-4 py-5 md:flex-row md:items-center md:justify-between text-left cursor-pointer"
      >
        <div className="flex flex-1 items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-primary/10 ring-1 ring-primary/20">
            <Boxes className="h-6 w-6 text-primary" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold">{APP_PLATFORM_NAME}</h3>
            <p className="text-sm text-muted-foreground">
              {isLoading
                ? "Loading platform metrics..."
                : isError
                  ? error instanceof Error
                    ? error.message
                    : "Failed to load statistics"
                  : "Dedicated Docker host fleet"}
            </p>
            {platform && platform.total > 0 && (
              <p className="text-xs text-muted-foreground">
                {platform.total} total server{platform.total !== 1 ? "s" : ""}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-4">
          {platform && platform.total > 0 && (
            <div className="text-right hidden md:block">
              <div className="text-sm font-semibold">
                {platform.total} server{platform.total !== 1 ? "s" : ""}
              </div>
              <div className="text-xs text-muted-foreground">
                {platform.byStatus.ready} ready
              </div>
            </div>
          )}
          <Status
            variant={statusVariant}
            label={getSummaryLabel()}
            size="sm"
            showPing={statusVariant === "running"}
            className="md:justify-end"
          />
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="space-y-4 border-t bg-muted/20 px-4 py-4 sm:px-6 animate-in fade-in-0 slide-in-from-top-2 duration-200">
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : isError ? (
            <div className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
              <Status variant="error" label="Error loading data" />
            </div>
          ) : platform ? (
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-muted-foreground">
                Status Breakdown
              </h4>
              <div className="grid grid-cols-2 gap-2">
                {BREAKDOWN.map(({ key, statusKey }) => {
                  const mapped = SERVER_STATUS[statusKey];
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-lg border p-2"
                    >
                      <Status
                        variant={mapped.variant}
                        label={mapped.label}
                        size="sm"
                        animated={mapped.animated}
                        showPing={mapped.animated}
                      />
                      <span className="font-semibold">{platform.byStatus[key]}</span>
                    </div>
                  );
                })}
              </div>
              {platform.total === 0 && (
                <p className="text-sm text-muted-foreground">
                  No App Platform servers provisioned yet.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              App Platform fleet metrics are unavailable.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
