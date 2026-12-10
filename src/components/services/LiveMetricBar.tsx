import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

interface LiveMetricBarProps {
  label: string;
  /** 0–100 live utilization. Omit / null when the API has no live sample. */
  percent?: number | null;
  /** Fallback caption when there is no live percent (plan RAM, pending, …). */
  fallback?: string;
  className?: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/**
 * Compact live utilization row. Renders a bar only when a real sample exists —
 * never fills a fake 0% “live” reading for missing RAM/CPU series.
 */
export function LiveMetricBar({
  label,
  percent,
  fallback,
  className,
}: LiveMetricBarProps) {
  const hasLive = typeof percent === "number" && Number.isFinite(percent);
  const value = hasLive ? clampPercent(percent) : null;

  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-center justify-between gap-2 text-[0.625rem] font-medium">
        <span className="text-muted-foreground">{label}</span>
        {value != null ? (
          <span className="tabular-nums text-foreground">{value.toFixed(1)}%</span>
        ) : (
          <span className="text-muted-foreground">{fallback ?? "—"}</span>
        )}
      </div>
      {value != null ? (
        <Progress value={value} className="h-1" />
      ) : (
        <div className="h-1 w-full bg-muted" />
      )}
    </div>
  );
}
