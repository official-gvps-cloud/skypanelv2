import { useNavigate } from "react-router-dom";
import { formatCurrency } from "@/lib/formatters";
import { Skeleton } from "@/components/ui/skeleton";
import { STAT_STRIP } from "./catalog";
import type { AdminDashboardSummary } from "./types";

function money(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return "—";
  try {
    return formatCurrency(Number(value), { billedUsd: true }) ?? `$${Number(value).toFixed(2)}`;
  } catch {
    return `$${Number(value).toFixed(2)}`;
  }
}

function count(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString();
}

function statValue(
  id: string,
  summary?: AdminDashboardSummary,
): { value: string; context: string } {
  if (!summary) {
    return { value: "—", context: "Loading…" };
  }
  switch (id) {
    case "income":
      return {
        value: money(summary.income.month),
        context: `${money(summary.income.allTime)} all-time`,
      };
    case "cash":
      return {
        value: money(summary.cash),
        context: "Wallet float across orgs",
      };
    case "clients":
      return {
        value: count(summary.clients),
        context: "Registered customer accounts",
      };
    case "tickets":
      return {
        value: count(summary.tickets.open + summary.tickets.inProgress),
        context: `${count(summary.tickets.urgent)} urgent · ${count(summary.tickets.inProgress)} in progress`,
      };
    case "overdue":
      return {
        value: count(summary.overdueInvoices),
        context: "Failed hosting and App Platform cycles",
      };
    case "upcoming":
      return {
        value: count(summary.upcomingPayments),
        context: "Renewals due in 14 days",
      };
    case "orders":
      return {
        value: count(summary.ordersInProgress),
        context: "Provisioning VPS, hosting, App Platform",
      };
    case "reminders":
      return {
        value: count(summary.reminders?.count),
        context:
          summary.reminders?.count === 1
            ? "Open reminder"
            : "Open reminders",
      };
    default:
      return { value: "—", context: "" };
  }
}

export function StatStrip({
  summary,
  isLoading,
}: {
  summary?: AdminDashboardSummary;
  isLoading?: boolean;
}) {
  const navigate = useNavigate();

  return (
    <div className="grid min-w-0 grid-cols-2 gap-px overflow-hidden border border-border bg-border sm:grid-cols-4 xl:grid-cols-8">
      {STAT_STRIP.map((stat) => {
        const Icon = stat.icon;
        const { value, context } = statValue(stat.id, summary);
        return (
          <button
            key={stat.id}
            type="button"
            onClick={() => {
              if (stat.href) navigate(stat.href);
            }}
            className="flex min-w-0 flex-col gap-2 border-l-2 border-l-primary/40 bg-card px-3 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {stat.label}
              </span>
              <Icon className="size-4 text-primary opacity-80" />
            </div>
            {isLoading && !summary ? (
              <Skeleton className="h-7 w-20" />
            ) : (
              <span className="truncate text-xl font-semibold tracking-tight text-foreground tabular-nums">
                {value}
              </span>
            )}
            <span className="truncate text-xs text-muted-foreground">{context}</span>
          </button>
        );
      })}
    </div>
  );
}
