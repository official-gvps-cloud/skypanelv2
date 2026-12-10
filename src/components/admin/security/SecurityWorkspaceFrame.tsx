import type { ReactNode } from "react";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { cn } from "@/lib/utils";

interface SecurityWorkspaceFrameProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  panelClassName?: string;
}

/** Shared framed surface for security tool panels (left accent matches portal lists). */
export function SecurityWorkspaceFrame({
  title,
  description,
  actions,
  children,
  className,
  panelClassName,
}: SecurityWorkspaceFrameProps) {
  return (
    <Frame
      className={cn("w-full border-l-2 border-l-primary/40", className)}
      stacked
      dense
    >
      <FrameHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <FrameTitle>{title}</FrameTitle>
          {description ? <FrameDescription>{description}</FrameDescription> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </FrameHeader>
      <FramePanel className={cn("p-0 shadow-none", panelClassName)}>{children}</FramePanel>
    </Frame>
  );
}
