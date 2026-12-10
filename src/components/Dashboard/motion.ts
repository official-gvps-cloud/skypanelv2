/**
 * Shared dashboard motion variants — workbench entrances, pane switches,
 * metric-bar growth. Mirrors the design draft's motion spec (slideUp 0.4s
 * cubic-bezier(0.4,0,0.2,1), 50ms staggers, 1.2s bar grow).
 * Always gate with usePrefersReducedMotion at the call site (pass reduced).
 */
import type { Transition, Variants } from "framer-motion";

export const DASHBOARD_EASE: [number, number, number, number] = [0.4, 0, 0.2, 1];

/** Metric bar fill: grows from the left edge (draft progressGrow). */
export const barGrow: Transition = {
  duration: 1.2,
  ease: [0.65, 0, 0.35, 1],
};

/** Parent container — stagger children on enter (50ms steps per draft). */
export function staggerContainer(reduced = false): Variants {
  return {
    hidden: { opacity: reduced ? 1 : 0 },
    show: {
      opacity: 1,
      transition: reduced
        ? { duration: 0.01 }
        : {
            staggerChildren: 0.05,
            delayChildren: 0.04,
          },
    },
  };
}

/** Standard section block: fade + 8px lift (draft slideUp). */
export function fadeUpItem(reduced = false): Variants {
  return {
    hidden: reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 },
    show: {
      opacity: 1,
      y: 0,
      transition: reduced
        ? { duration: 0.01 }
        : { duration: 0.4, ease: DASHBOARD_EASE },
    },
  };
}

/** Tab-pane content: plays on mount of each newly selected pane. */
export function paneEnter(reduced = false): Variants {
  return {
    hidden: reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 },
    show: {
      opacity: 1,
      y: 0,
      transition: reduced
        ? { duration: 0.01 }
        : {
            duration: 0.4,
            ease: DASHBOARD_EASE,
            staggerChildren: 0.05,
            delayChildren: 0.04,
          },
    },
  };
}
