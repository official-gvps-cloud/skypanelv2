/**
 * PricingComparisonMatrix — plans as columns, grouped feature rows.
 * Shared chrome for hosting and App Platform comparison on /pricing.
 */

import { Fragment, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PricingComparisonHeader {
  id: string;
  title: ReactNode;
  badges?: ReactNode;
  price: ReactNode;
  cta?: ReactNode;
  highlighted?: boolean;
}

export type PricingComparisonCell =
  | { type: "text"; value: string }
  | { type: "check"; included: boolean }
  | { type: "absent" };

export interface PricingComparisonRow {
  key: string;
  label: string;
  cells: PricingComparisonCell[];
}

export interface PricingComparisonGroup {
  id: string;
  label: string;
  rows: PricingComparisonRow[];
}

interface PricingComparisonMatrixProps {
  headers: PricingComparisonHeader[];
  groups: PricingComparisonGroup[];
  emptyMessage?: string;
  featureColumnLabel?: string;
}

function CellValue({ cell }: { cell: PricingComparisonCell }) {
  if (cell.type === "absent") {
    return <span className="text-muted-foreground">—</span>;
  }
  if (cell.type === "check") {
    if (!cell.included) {
      return <span className="text-muted-foreground">—</span>;
    }
    return <Check className="mx-auto h-4 w-4 text-primary" aria-label="Included" />;
  }
  return <span className="tabular-nums">{cell.value}</span>;
}

export function PricingComparisonMatrix({
  headers,
  groups,
  emptyMessage = "No plans available.",
  featureColumnLabel = "Feature",
}: PricingComparisonMatrixProps) {
  if (headers.length === 0) {
    return (
      <div className="storefront-table p-10 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  const colCount = headers.length + 1;

  return (
    <div className="storefront-table overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-30 min-w-[160px] border-b border-border/60 bg-muted/70 px-3 py-3 text-left align-bottom text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {featureColumnLabel}
            </th>
            {headers.map((header) => (
              <th
                key={header.id}
                scope="col"
                className={cn(
                  "min-w-[160px] border-b border-border/60 px-3 py-3 text-center align-bottom",
                  header.highlighted ? "bg-primary/5" : "bg-muted",
                )}
              >
                <div className="space-y-2">
                  <div className="font-semibold text-foreground">{header.title}</div>
                  {header.badges ? (
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      {header.badges}
                    </div>
                  ) : null}
                  <div>{header.price}</div>
                  {header.cta ? <div className="pt-1">{header.cta}</div> : null}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <Fragment key={group.id}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={colCount}
                  className="sticky left-0 bg-muted/80 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {group.label}
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.key} className="group border-t border-border/60">
                  <th
                    scope="row"
                    className="sticky left-0 z-20 bg-card px-3 py-2 text-left font-medium text-foreground group-hover:bg-muted/40"
                  >
                    {row.label}
                  </th>
                  {row.cells.map((cell, index) => (
                    <td
                      key={`${row.key}-${headers[index]?.id ?? index}`}
                      className={cn(
                        "px-3 py-2 text-center align-middle",
                        headers[index]?.highlighted ? "bg-primary/5" : "bg-card",
                        "group-hover:bg-muted/30",
                      )}
                    >
                      <CellValue cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
