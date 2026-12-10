import { Skeleton } from "@/components/ui/skeleton";

/** Loading shell: welcome hero, then tabs + pane KPI band + service cards, then activity rail. */
export function DashboardSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-72" />
          </div>
          <Skeleton className="h-20 w-44" />
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex w-full items-center gap-1.5 overflow-x-auto rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30 p-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton
            key={i}
            className="h-8 w-28 shrink-0 rounded-md border border-border bg-card"
          />
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-6 lg:flex-row lg:items-stretch">
        {/* Left column: tabs + pane */}
        <div className="flex min-h-0 flex-1 flex-col gap-6 lg:min-w-0">
          <div className="grid grid-cols-1 gap-1 rounded-md bg-muted p-[3px] sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-9 rounded-md bg-card" />
            ))}
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30">
            <div className="grid grid-cols-1 gap-px border-b border-border bg-foreground/15 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="flex flex-col gap-2 bg-card p-3"
                >
                  <Skeleton className="h-2.5 w-16" />
                  <Skeleton className="h-6 w-20" />
                </div>
              ))}
            </div>
            <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-24" />
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="flex flex-col gap-3 rounded-lg border border-border p-4"
                  >
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-32" />
                        <Skeleton className="h-2.5 w-40" />
                      </div>
                    </div>
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-1 w-full" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Cycle strip */}
          <div className="shrink-0 rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30 p-1">
            <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-muted/20 p-4 md:flex-row md:items-center">
              <div className="flex items-center gap-3">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-1 w-32" />
              </div>
              <Skeleton className="h-3 w-48" />
            </div>
          </div>
        </div>

        {/* Right column: activity rail */}
        <div className="flex w-full flex-col lg:w-[320px] lg:shrink-0 lg:self-stretch">
          <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30">
            <div className="flex items-center justify-between border-b border-border bg-card px-4 py-3">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-2.5 w-8" />
            </div>
            <div className="flex-1 space-y-6 bg-card px-4 py-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-start gap-3">
                  <Skeleton className="size-5 shrink-0 rounded-full" />
                  <div className="w-full space-y-1.5">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-2.5 w-20" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
