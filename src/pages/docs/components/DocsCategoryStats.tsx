import { Clock, FileText, RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  estimateReadingTime,
  formatRelativeDate,
} from "../lib/docsContent";
import type { DocumentationArticle } from "@/types/documentation";

interface DocsCategoryStatsProps {
  articles: DocumentationArticle[];
  className?: string;
}

/**
 * Three-up stat row shown on the category landing under the hero. Renders
 * article count, last-updated timestamp (max of all article `updated_at`),
 * and total reading time summed across articles.
 */
export function DocsCategoryStats({
  articles,
  className,
}: DocsCategoryStatsProps) {
  if (!articles || articles.length === 0) return null;

  const count = articles.length;

  const lastUpdated = articles
    .map((a) => (a.updated_at ? new Date(a.updated_at).getTime() : 0))
    .filter((t) => Number.isFinite(t) && t > 0)
    .reduce<number>((max, t) => (t > max ? t : max), 0);
  const updatedLabel = lastUpdated
    ? formatRelativeDate(new Date(lastUpdated).toISOString())
    : null;

  const totalMinutes = articles.reduce(
    (sum, a) => sum + (estimateReadingTime(a.summary ?? "") || 0),
    0,
  );

  const stats: { icon: typeof FileText; label: string; value: string }[] = [
    { icon: FileText, label: "Articles", value: String(count) },
    ...(updatedLabel
      ? [{ icon: RefreshCw, label: "Updated", value: updatedLabel }]
      : []),
    {
      icon: Clock,
      label: "Read time",
      value: totalMinutes > 0 ? `${totalMinutes} min` : "—",
    },
  ];

  return (
    <ul
      className={cn(
        "flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border/40 pb-5 text-xs text-muted-foreground",
        className,
      )}
    >
      {stats.map(({ icon: Icon, label, value }) => (
        <li key={label} className="flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-primary" />
          <span className="font-medium text-foreground">{value}</span>
          <span>{label}</span>
        </li>
      ))}
    </ul>
  );
}
