import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface BulkAction<TData> {
  id: string;
  label: string;
  onClick: (rows: TData[]) => void;
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost";
  disabled?: boolean;
}

interface BulkActionBarProps<TData> {
  count: number;
  rows: TData[];
  actions: BulkAction<TData>[];
  onClear: () => void;
  className?: string;
  leading?: ReactNode;
}

export function BulkActionBar<TData>({
  count,
  rows,
  actions,
  onClear,
  className,
  leading,
}: BulkActionBarProps<TData>) {
  if (count <= 0) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 border border-border bg-muted/40 px-3 py-2",
        className,
      )}
      role="status"
      aria-live="polite"
    >
      {leading}
      <span className="text-sm font-medium">
        {count} selected
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {actions.map((action) => (
          <Button
            key={action.id}
            type="button"
            size="sm"
            variant={action.variant ?? "outline"}
            disabled={action.disabled}
            onClick={() => action.onClick(rows)}
          >
            {action.label}
          </Button>
        ))}
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>
    </div>
  );
}
