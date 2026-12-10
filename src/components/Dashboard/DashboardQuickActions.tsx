import type { ReactNode } from "react";
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { fadeUpItem } from "./motion";

export interface DashboardQuickAction {
  title: string;
  /** Compact toolbar label; falls back to title. */
  shortTitle?: string;
  /** Surfaced as the chip tooltip. */
  description: string;
  to: string;
  icon: ReactNode;
  /** "create" actions sit before the divider, "manage" actions after. */
  group?: "create" | "manage";
  onNavigate?: () => void;
}

interface DashboardQuickActionsProps {
  actions: DashboardQuickAction[];
}

/**
 * Workbench toolbar: the permission-gated quick actions rendered as a single
 * compact row of icon chips inside a frame-accent well. Create actions and
 * manage actions are separated by a hairline divider.
 */
export function DashboardQuickActions({ actions }: DashboardQuickActionsProps) {
  const reduced = usePrefersReducedMotion();

  if (actions.length === 0) return null;

  const hasCreate = actions.some((action) => action.group === "create");
  const hasManage = actions.some((action) => action.group !== "create");

  return (
    <motion.div
      variants={fadeUpItem(reduced)}
      initial="hidden"
      animate="show"
      aria-label="Quick actions"
      className="flex w-full items-center gap-1.5 overflow-x-auto rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30 p-1"
    >
      {actions.map((action, index) => {
        const startsManageGroup =
          hasCreate &&
          hasManage &&
          action.group !== "create" &&
          actions[index - 1]?.group === "create";

        return (
          <Fragment key={action.title}>
            {startsManageGroup ? (
              <div
                aria-hidden="true"
                className="mx-1 h-6 w-px shrink-0 bg-foreground/15"
              />
            ) : null}
            <Link
              to={action.to}
              onClick={action.onNavigate}
              title={action.description}
              className="group flex shrink-0 items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-all hover:border-primary/40 active:scale-[0.96] active:bg-muted"
            >
              <span
                className={
                  index === 0
                    ? "[&_svg]:size-4 [&_svg]:text-primary"
                    : "[&_svg]:size-4 [&_svg]:text-muted-foreground group-hover:[&_svg]:text-primary"
                }
                aria-hidden="true"
              >
                {action.icon}
              </span>
              {action.shortTitle ?? action.title}
            </Link>
          </Fragment>
        );
      })}
    </motion.div>
  );
}
