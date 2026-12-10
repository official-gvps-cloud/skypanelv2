"use client";

import { Frame, FramePanel } from "@/components/shared/frame";

type ConsoleRow = {
  name: string;
  status: string;
  spec: string;
};

export function HomeConsoleStage({
  regionCount,
  hourlyFrom,
  rows,
}: {
  regionCount: number;
  hourlyFrom: string | null;
  rows: ConsoleRow[];
}) {
  const displayRows =
    rows.length > 0
      ? rows.slice(0, 4)
      : [
          { name: "frankfurt-1", status: "running", spec: "2 vCPU" },
          { name: "newark-4", status: "running", spec: "4 vCPU" },
          { name: "singapore-2", status: "running", spec: "1 vCPU" },
        ];

  return (
    <Frame stacked dense className="home-stage-frame overflow-hidden">
      <FramePanel className="space-y-4 px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between">
          <p className="storefront-kicker text-primary">Your services</p>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
            Active
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-[0.5rem] border border-border/70 bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Regions</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {regionCount > 0 ? `${regionCount}+` : "—"}
            </p>
          </div>
          <div className="rounded-[0.5rem] border border-border/70 bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">From</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{hourlyFrom ?? "—"}</p>
          </div>
          <div className="rounded-[0.5rem] border border-border/70 bg-background px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">Provision</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">~45s</p>
          </div>
        </div>
      </FramePanel>
      <FramePanel className="p-0">
        <ul className="divide-y divide-border">
          {displayRows.map((row) => (
            <li
              key={row.name}
              className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-3 sm:px-5"
            >
              <span className="truncate text-sm font-medium">{row.name}</span>
              <span className="text-xs font-medium capitalize text-emerald-700 dark:text-emerald-400">
                {row.status}
              </span>
              <span className="text-xs text-muted-foreground">{row.spec}</span>
            </li>
          ))}
        </ul>
      </FramePanel>
    </Frame>
  );
}

export default HomeConsoleStage;
