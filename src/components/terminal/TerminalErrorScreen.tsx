import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface TerminalErrorScreenProps {
  title?: string;
  message?: string;
  code?: string;
  className?: string;
  children?: ReactNode;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}

export function TerminalErrorScreen({
  title = "Something went wrong",
  message,
  code,
  className,
  children,
  primaryHref = "/",
  primaryLabel = "Go home",
  secondaryHref,
  secondaryLabel,
}: TerminalErrorScreenProps) {
  return (
    <div className={cn("flex min-h-[50vh] flex-col items-center justify-center gap-3 px-4 text-center", className)}>
      {code ? <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{code}</p> : null}
      <h1 className="text-lg font-semibold">{title}</h1>
      {message ? <p className="max-w-md text-sm text-muted-foreground">{message}</p> : null}
      {children}
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <a href={primaryHref}>{primaryLabel}</a>
        </Button>
        {secondaryHref ? (
          <Button variant="outline" asChild>
            <a href={secondaryHref}>{secondaryLabel ?? "Back"}</a>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export default TerminalErrorScreen;
