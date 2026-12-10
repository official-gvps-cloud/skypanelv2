import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Suggestion {
  label: string;
  href: string;
}

interface TerminalEmptyStateProps {
  title?: string;
  description?: string;
  art?: string;
  suggestions?: Suggestion[];
  className?: string;
  children?: ReactNode;
}

export function TerminalEmptyState({
  title = "Nothing here yet",
  description,
  suggestions,
  className,
  children,
}: TerminalEmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 py-16 text-center", className)}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {description ? <p className="max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {children}
      {suggestions?.length ? (
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {suggestions.map((s) => (
            <Button key={s.href} variant="outline" size="sm" asChild>
              <a href={s.href}>{s.label}</a>
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default TerminalEmptyState;
