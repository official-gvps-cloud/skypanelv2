import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function TerminalPromptLabel({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return <span className={cn("text-xs font-medium text-muted-foreground", className)}>{children}</span>;
}

export default TerminalPromptLabel;
