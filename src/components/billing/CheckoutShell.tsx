import type { ReactNode } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

/**
 * Two-column purchase layout shared by web hosting and App Platform.
 * Each product page supplies its own fields. There is no product switcher.
 */
export function CheckoutShell({
  title,
  description,
  actions,
  children,
  summary,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  summary?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-lg font-medium">{title}</h2>
          {description ? (
            <p className="text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions}
      </div>
      {summary ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-4">{children}</div>
          <div className="lg:sticky lg:top-4">{summary}</div>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** Section card: same shell as the dashboard stat tiles. */
export function CheckoutSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

/** Monthly total, matching StatCard: muted label, large value, separator, context. */
export function CheckoutTotal({
  label,
  value,
  context,
}: {
  label: string;
  value: string;
  context?: string;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="text-2xl font-medium tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      {context ? (
        <>
          <Separator />
          <p className="text-xs text-muted-foreground">{context}</p>
        </>
      ) : null}
    </div>
  );
}
