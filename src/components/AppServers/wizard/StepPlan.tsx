import { ArrowRightLeft, Check, Cpu, Database, MemoryStick } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import type { PlatformPlanOption } from "./types";

interface StepPlanProps {
  plans: PlatformPlanOption[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  value: string;
  onChange: (planId: string) => void;
}

/**
 * Spec rows come from the admin-authored `specifications` jsonb. Same fallback
 * chain as AdminServersSection: vcpus/cpu/cores, memory/memory_mb/ram,
 * disk/storage, transfer/bandwidth.
 */
function readSpecNumber(specs: any, keys: string[]): number | undefined {
  for (const key of keys) {
    const parsed = Number(specs?.[key]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function formatMemory(mb: number): string {
  return mb >= 1024 ? `${Math.round(mb / 1024)} GB RAM` : `${mb} MB RAM`;
}

function formatDisk(gb: number): string {
  return `${gb} GB Disk`;
}

function formatTransfer(gb: number): string {
  return gb >= 1000 ? `${gb / 1000} TB Transfer` : `${gb} GB Transfer`;
}

export function StepPlan({
  plans,
  isLoading,
  isError,
  onRetry,
  value,
  onChange,
}: StepPlanProps) {
  const { formatPrice } = useMoneyFormat();

  if (isLoading) {
    return (
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="flex h-32 animate-pulse flex-col justify-between border border-border bg-muted/30 p-4"
            >
              <div className="h-4 w-1/2 bg-muted" />
              <div className="h-3 w-2/3 bg-muted/70" />
              <div className="h-3 w-1/3 bg-muted/50" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-lg space-y-3 border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
        <p className="text-sm text-muted-foreground">
          Could not load App Platform plans.
        </p>
        <Button onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }

  if (plans.length === 0) {
    return (
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
        <p className="text-sm text-muted-foreground">
          No App Platform plans are available. Ask an admin to add one.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {plans.map((plan) => {
        const selected = plan.id === value;
        const specs = plan.specifications as any;
        const vcpus = readSpecNumber(specs, ["vcpus", "cpu", "cores"]);
        const memory = readSpecNumber(specs, ["memory", "memory_mb", "ram"]);
        const disk = readSpecNumber(specs, ["disk", "storage"]);
        const transfer = readSpecNumber(specs, ["transfer", "bandwidth"]);
        const specRows: { icon: typeof Cpu; label: string }[] = [];
        if (vcpus !== undefined) specRows.push({ icon: Cpu, label: `${vcpus} vCPU` });
        if (memory !== undefined) specRows.push({ icon: MemoryStick, label: formatMemory(memory) });
        if (disk !== undefined) specRows.push({ icon: Database, label: formatDisk(disk) });
        if (transfer !== undefined) {
          specRows.push({ icon: ArrowRightLeft, label: formatTransfer(transfer) });
        }
        // Specs are admin-optional; fall back to the guaranteed min_ram_mb.
        if (specRows.length === 0 && plan.min_ram_mb) {
          specRows.push({ icon: MemoryStick, label: formatMemory(plan.min_ram_mb) });
        }

        return (
          <button
            key={plan.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(plan.id)}
            className={cn(
              "flex flex-col gap-3 rounded-lg bg-card p-4 text-left ring-1 ring-foreground/10 border-l-2 border-l-primary/40 transition-colors",
              selected ? "ring-primary" : "hover:bg-muted/40",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{plan.name}</span>
              {selected ? <Check className="h-4 w-4 text-primary" /> : null}
            </div>

            <span className="text-lg font-semibold tabular-nums">
              {formatPrice(Number(plan.price_monthly))}
              <span className="text-sm font-normal text-muted-foreground"> / month</span>
            </span>

            {specRows.length > 0 ? (
              <ul className="mt-auto grid gap-1.5 border-t border-border pt-3">
                {specRows.map((row) => (
                  <li
                    key={row.label}
                    className="flex items-center gap-2 text-xs text-muted-foreground"
                  >
                    <row.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                    {row.label}
                  </li>
                ))}
              </ul>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
