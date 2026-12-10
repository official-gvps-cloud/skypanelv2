/**
 * Auto-refresh interval dropdown — shared admin toolbar control
 * (support inbox queue, operations cockpit).
 */

import { TimerIcon } from "lucide-react";

import {
  AUTO_REFRESH_OPTIONS,
  type AutoRefreshInterval,
} from "@/hooks/useAutoRefreshInterval";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface AutoRefreshSelectProps {
  value: AutoRefreshInterval;
  onValueChange: (value: AutoRefreshInterval) => void;
  className?: string;
}

export function AutoRefreshSelect({
  value,
  onValueChange,
  className,
}: AutoRefreshSelectProps) {
  return (
    <Select
      value={value}
      onValueChange={(v) => onValueChange(v as AutoRefreshInterval)}
    >
      <SelectTrigger
        size="sm"
        className={cn("w-full sm:w-[148px]", className)}
        aria-label="Auto-refresh interval"
      >
        <TimerIcon className="mr-1.5 size-3.5 shrink-0 text-muted-foreground" />
        <SelectValue placeholder="Auto-refresh" />
      </SelectTrigger>
      <SelectContent>
        {AUTO_REFRESH_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
