import { Badge } from "@/components/reui/badge";
import { cn } from "@/lib/utils";
import {
  daysUntil,
  formatDaysRemaining,
  remainingToneFromDays,
  walletRunway,
  type RemainingTone,
} from "@/lib/serviceRunway";

const TONE_VARIANT: Record<
  RemainingTone,
  "success-light" | "warning-light" | "destructive-light"
> = {
  ok: "success-light",
  warning: "warning-light",
  critical: "destructive-light",
};

function RemainingChip({
  text,
  tone,
  className,
}: {
  text: string;
  tone: RemainingTone;
  className?: string;
}) {
  return (
    <Badge
      variant={TONE_VARIANT[tone]}
      size="sm"
      className={cn("font-normal tabular-nums", className)}
    >
      {text}
    </Badge>
  );
}

/** Remaining days until a real billing/period timestamp. Renders em-dash when missing. */
export function CycleRemaining({
  iso,
  prefix,
  className,
}: {
  iso: string | null | undefined;
  prefix?: string;
  className?: string;
}) {
  const days = daysUntil(iso);
  const label = formatDaysRemaining(days);
  if (!label) {
    return <span className={cn("text-muted-foreground", className)}>—</span>;
  }
  return (
    <RemainingChip
      text={prefix ? `${prefix} · ${label}` : label}
      tone={remainingToneFromDays(days)}
      className={className}
    />
  );
}

/** Org wallet runtime estimate for hourly products. Never invents a monthly cycle. */
export function WalletRunwayChip({
  balance,
  hourlyBurn,
  className,
}: {
  balance: number;
  hourlyBurn: number;
  className?: string;
}) {
  const runway = walletRunway(balance, hourlyBurn);
  return (
    <RemainingChip text={runway.text} tone={runway.tone} className={className} />
  );
}
