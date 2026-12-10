import * as React from "react";
import { cn } from "@/lib/utils";

export type TerminalPanelTone = "default" | "subdued" | "alert" | "success";

export interface TerminalPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  /** Screen reader label for the pane (defaults to title) */
  titleId?: string;
  /** Classes for the body region below the title bar */
  bodyClassName?: string;
  /** Optional banner rendered inside the header, right of the title */
  banner?: React.ReactNode;
  tone?: TerminalPanelTone;
  /**
   * @deprecated Terminal traffic-light chrome removed (Phase 0). Kept for call-site API compatibility; ignored.
   */
  traffic?: boolean;
  /**
   * @deprecated Terminal `$` prompt chrome removed (Phase 0). Kept for call-site API compatibility; ignored.
   */
  prompt?: string;
  /** Soft left-edge emphasis */
  glow?: boolean;
}

const toneBorder: Record<TerminalPanelTone, string> = {
  default: "border-l-primary/40",
  subdued: "border-l-muted-foreground/30",
  alert: "border-l-destructive/50",
  success: "border-l-primary/55",
};

const toneHeader: Record<TerminalPanelTone, string> = {
  default: "bg-muted/30",
  subdued: "bg-muted/15",
  alert: "bg-destructive/5",
  success: "bg-primary/[0.06]",
};

/**
 * Workspace panel: Card-style surface with a plain title header.
 * Former terminal chrome (brackets, traffic lights, `$` prompt, mono tracking)
 * was removed to match the shadcn base-nova / ReUI design system.
 * Content-sized by default; pass className "h-full" or "flex-1" for fill panes
 * (e.g. AppLayout WORKSPACE). Body scrolls when the section is given a fixed height.
 */
export const TerminalPanel = React.forwardRef<HTMLDivElement, TerminalPanelProps>(
  (
    {
      className,
      title,
      titleId,
      bodyClassName,
      banner,
      children,
      tone = "default",
      traffic: _traffic = false,
      prompt: _prompt,
      glow = false,
      ...props
    },
    ref,
  ) => {
    const headingId =
      titleId ?? `terminal-panel-${title.replace(/\s+/g, "-").toLowerCase()}`;

    return (
      <section
        ref={ref}
        role="region"
        aria-labelledby={headingId}
        data-slot="terminal-panel"
        className={cn(
          // Content-sized by default; fill panes opt in with className ("h-full" / "flex-1").
          "flex min-h-0 flex-col overflow-hidden rounded-lg bg-card text-card-foreground ring-1 ring-foreground/10",
          "border-l-2",
          toneBorder[tone],
          glow &&
            "shadow-[0_0_24px_-8px_color-mix(in_oklab,var(--primary)_35%,transparent)]",
          className,
        )}
        {...props}
      >
        <header
          className={cn(
            "flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2.5",
            toneHeader[tone],
          )}
        >
          <h2
            id={headingId}
            className="min-w-0 truncate text-sm font-medium leading-snug text-foreground"
          >
            {title}
          </h2>
          {banner ? <div className="flex min-w-0 shrink-0 items-center">{banner}</div> : null}
        </header>
        <div className={cn("min-h-0 flex-1 overflow-auto", bodyClassName)}>
          {children}
        </div>
      </section>
    );
  },
);
TerminalPanel.displayName = "TerminalPanel";

export default TerminalPanel;
