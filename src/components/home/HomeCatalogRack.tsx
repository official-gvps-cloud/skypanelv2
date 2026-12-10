"use client";

import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";

export type CatalogPlan = {
  id: string;
  name: string;
  price_hourly?: number | string | null;
  specifications?: Record<string, unknown> | null;
};

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function parseNumber(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function planSpecs(plan: CatalogPlan): string[] {
  const specs = asRecord(plan.specifications) ?? {};
  const rows: string[] = [];

  const vcpus = parseNumber(specs.vcpus);
  if (vcpus) rows.push(`${vcpus} vCPU`);

  const memoryGb =
    parseNumber(specs.memory_gb) ??
    (parseNumber(specs.memory) != null
      ? Math.round(parseNumber(specs.memory)! / 1024)
      : null);
  if (memoryGb) rows.push(`${memoryGb} GB RAM`);

  const storageGb =
    parseNumber(specs.storage_gb) ??
    (parseNumber(specs.disk) != null
      ? Math.round(parseNumber(specs.disk)! / 1024)
      : null);
  if (storageGb) rows.push(`${storageGb} GB`);

  const transferGb =
    parseNumber(specs.transfer_gb) ??
    parseNumber(specs.bandwidth_gb) ??
    parseNumber(specs.transfer);
  if (transferGb) {
    rows.push(transferGb >= 1000 ? `${transferGb / 1000} TB xfer` : `${transferGb} GB xfer`);
  }

  return rows.slice(0, 4);
}

export function HomeCatalogRack({
  plans,
  formatHourly,
  className,
}: {
  plans: CatalogPlan[];
  formatHourly: (amount: number | string | null | undefined) => string;
  className?: string;
}) {
  if (plans.length === 0) return null;

  return (
    <div className={cn("home-stage-frame grid grid-cols-2 sm:grid-cols-3", className)}>
      {plans.map((plan) => {
        const specs = planSpecs(plan);
        const hourly = parseNumber(plan.price_hourly);
        return (
          <Link
            key={plan.id}
            to="/pricing"
            className="home-rack-tile flex flex-col gap-4 p-4 sm:p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium tracking-tight">{plan.name}</p>
              <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
            </div>
            <p className="break-words text-xl leading-tight font-medium tracking-tight tabular-nums sm:text-2xl">
              {hourly != null ? formatHourly(hourly) : "—"}
              <span className="ml-1 text-xs font-normal text-muted-foreground">/hr</span>
            </p>
            <ul className="mt-auto space-y-1 text-xs text-muted-foreground">
              {specs.map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
          </Link>
        );
      })}
    </div>
  );
}

export default HomeCatalogRack;
