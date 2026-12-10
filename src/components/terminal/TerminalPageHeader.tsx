import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface TerminalPageHeaderProps {
  title?: string;
  description?: string;
  className?: string;
  actions?: ReactNode;
  children?: ReactNode;
}

export function TerminalPageHeader({
  title,
  description,
  className,
  actions,
  children,
}: TerminalPageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0 space-y-1">
        {title ? <h1 className="text-2xl font-semibold tracking-tight">{title}</h1> : null}
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export default TerminalPageHeader;
