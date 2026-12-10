import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

interface StatCardProps {
  title: React.ReactNode;
  value: React.ReactNode;
  context: React.ReactNode;
  /**
   * Optional accent icon (Lucide element). When omitted the tile renders
   * title / value / separator / context only — the canonical VPS look.
   */
  icon?: React.ReactNode;
  /**
   * Controls the icon-box background + svg color. "primary" is the highlight
   * tone (use for the lead metric); "muted" blends with the panel.
   */
  iconTone?: "primary" | "muted";
  className?: string;
}

/**
 * KPI tile — flat Card shell matching the dashboard's TerminalPanel look
 * (bg-card + ring-1 ring-foreground/10 from the Card base, plus the
 * signature border-l-2 border-l-primary/40 left accent). Composition:
 * title row (icon top-right when provided) / large value / separator /
 * context. The single source of truth for stat cards across the product;
 * adopted by VPS Instances, Volumes, and SSH Keys.
 */
export function StatCard({
  title,
  value,
  context,
  icon,
  iconTone = "muted",
  className,
}: StatCardProps) {
  return (
    <Card className={cn("border-l-2 border-l-primary/40", className)}>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-muted-foreground text-sm font-medium">{title}</h3>
          {icon ? (
            <div
              className={cn(
                "rounded-lg p-3 [&_svg]:h-5 [&_svg]:w-5",
                iconTone === "primary"
                  ? "bg-primary/10 [&_svg]:text-primary"
                  : "bg-muted/50 [&_svg]:text-foreground",
              )}
            >
              {icon}
            </div>
          ) : null}
        </div>
        <div className="space-y-2.5">
          <span className="text-foreground text-2xl font-medium tracking-tight tabular-nums">
            {value}
          </span>
          <Separator />
          <div className="text-muted-foreground text-xs">{context}</div>
        </div>
      </CardContent>
    </Card>
  );
}
