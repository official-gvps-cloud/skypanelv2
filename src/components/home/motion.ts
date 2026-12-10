/**
 * Shared homepage motion variants — scroll reveals, staggers, viewport defaults.
 * Always gate continuous / heavy motion with usePrefersReducedMotion at the call site.
 */
import type { Transition, Variants } from "framer-motion";

export const HOME_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const HOME_VIEWPORT = {
  once: true,
  amount: 0.2,
  margin: "0px 0px -8% 0px",
} as const;

export const homeSpringSoft: Transition = {
  type: "spring",
  stiffness: 320,
  damping: 30,
  mass: 0.85,
};

/** Parent container — stagger children on enter. */
export function revealContainer(reduced = false): Variants {
  return {
    hidden: { opacity: reduced ? 1 : 0 },
    show: {
      opacity: 1,
      transition: reduced
        ? { duration: 0.01 }
        : {
            staggerChildren: 0.08,
            delayChildren: 0.04,
          },
    },
  };
}

/** Standard section block: fade + lift. */
export function revealItem(reduced = false): Variants {
  return {
    hidden: reduced
      ? { opacity: 1, y: 0 }
      : { opacity: 0, y: 22 },
    show: {
      opacity: 1,
      y: 0,
      transition: reduced
        ? { duration: 0.01 }
        : { duration: 0.5, ease: HOME_EASE },
    },
  };
}

/** Softer lift for dense grids. */
export function revealItemSoft(reduced = false): Variants {
  return {
    hidden: reduced
      ? { opacity: 1, y: 0 }
      : { opacity: 0, y: 14 },
    show: {
      opacity: 1,
      y: 0,
      transition: reduced
        ? { duration: 0.01 }
        : { duration: 0.4, ease: HOME_EASE },
    },
  };
}

/** Scale-in for featured panels (CTA, pricing cards). */
export function revealPanel(reduced = false): Variants {
  return {
    hidden: reduced
      ? { opacity: 1, y: 0, scale: 1 }
      : { opacity: 0, y: 18, scale: 0.98 },
    show: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: reduced
        ? { duration: 0.01 }
        : { duration: 0.55, ease: HOME_EASE },
    },
  };
}

/** Hero / load stagger child (blur optional — skip when reduced). */
export const heroFadeUp: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: HOME_EASE },
  },
};
