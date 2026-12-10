import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Cpu, Server } from "lucide-react";

import {
  formatMemory,
  formatMonthlyPrice,
  formatStorage,
  formatTransfer,
} from "../lib/docsContent";

export interface VpsPlan {
  id: number | string;
  name: string;
  /** Wholesale fields — present on admin/authenticated shapes only. */
  base_price?: number;
  markup_price?: number;
  /** Sold monthly price from public pricing API. */
  price_monthly?: number;
  price_hourly?: number;
  specifications: {
    vcpus?: number;
    memory?: number;
    disk?: number;
    transfer?: number;
    transfer_gb?: number;
    [key: string]: unknown;
  };
  type_class?: string;
}

interface DocsPlanTableProps {
  plans: VpsPlan[];
}

function readSpec(
  specs: VpsPlan["specifications"],
  keys: string[],
): number {
  for (const key of keys) {
    const value = Number(specs[key]);
    if (Number.isFinite(value) && value !== 0) return value;
  }
  return 0;
}

export function DocsPlanTable({ plans }: DocsPlanTableProps) {
  return (
    <div className="storefront-table">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[34%]">Plan</TableHead>
            <TableHead>vCPUs</TableHead>
            <TableHead>RAM</TableHead>
            <TableHead>Storage</TableHead>
            <TableHead>Transfer</TableHead>
            <TableHead className="text-right">Price</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {plans.map((plan) => {
            const specs = plan.specifications || {};
            const vcpus = readSpec(specs, ["vcpus", "cpu_cores"]);
            const memory = readSpec(specs, ["memory", "memory_gb"]);
            const disk = readSpec(specs, ["disk", "storage_gb"]);
            const transfer = readSpec(specs, [
              "transfer",
              "transfer_gb",
              "bandwidth_gb",
            ]);
            const price =
              typeof plan.price_monthly === "number" && Number.isFinite(plan.price_monthly)
                ? Number(plan.price_monthly)
                : (Number(plan.base_price || 0) + Number(plan.markup_price || 0));
            return (
              <TableRow key={plan.id}>
                <TableCell className="font-semibold text-foreground">
                  <span className="flex items-center gap-2">
                    <Server className="h-3.5 w-3.5 text-primary/70" />
                    {plan.name}
                  </span>
                </TableCell>
                <TableCell>{vcpus}</TableCell>
                <TableCell>{formatMemory(memory)}</TableCell>
                <TableCell>{formatStorage(disk)}</TableCell>
                <TableCell>{formatTransfer(transfer)}</TableCell>
                <TableCell className="text-right font-semibold">
                  {formatMonthlyPrice(price)}/mo
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

interface DocsPlanGroupsProps {
  groups: Array<[string, VpsPlan[]]>;
  resolveLabel: (typeClass: string) => string;
  loading?: boolean;
}

export function DocsPlanGroups({
  groups,
  resolveLabel,
  loading,
}: DocsPlanGroupsProps) {
  if (loading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-16 rounded-[0.5rem] border border-border/40 bg-card/30"
          />
        ))}
      </div>
    );
  }
  if (groups.length === 0) {
    return (
      <div className="rounded-[0.625rem] border border-dashed border-border/60 bg-card/30 py-8 text-center text-sm text-muted-foreground">
        No VPS plans are currently configured.
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {groups.map(([typeClass, plans]) => (
        <section key={typeClass} className="space-y-2">
          <header className="flex items-center gap-2">
            <Cpu className="h-3.5 w-3.5 text-primary" />
            <h4 className="storefront-kicker text-foreground">
              {resolveLabel(typeClass)}
            </h4>
            <Badge
              variant="secondary"
              className="text-[10px] font-normal"
            >
              {plans.length} plan{plans.length !== 1 ? "s" : ""}
            </Badge>
          </header>
          <DocsPlanTable plans={plans} />
        </section>
      ))}
    </div>
  );
}
