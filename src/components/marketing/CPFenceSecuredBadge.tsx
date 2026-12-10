import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/** cPFence logo served from our own hosting panel (vendor wp-content URL retired). */
const BADGE_SRC =
  "https://cp.gvps.cloud:9095/static/logo.png";
const BADGE_ALT = "cPFence security badge";
const BADGE_TITLE =
  "cPFence security included free on all Enhance web hosting plans";
const CPFENCE_URL = "https://cpfence.app/";

/** Native logo is 2154×510 (~4.22:1). Keep explicit dimensions to reduce CLS. */
const SIZE_MAP = {
  /** Footer / compact trust placement — large enough for wordmark legibility */
  sm: { height: 48, width: 203, className: "h-12 w-auto" },
  /** Hosting marketing strip */
  md: { height: 56, width: 237, className: "h-14 w-auto" },
} as const;

const linkClassName =
  "inline-flex shrink-0 items-center opacity-90 transition-opacity hover:opacity-100";

export type CPFenceSecuredBadgeSize = keyof typeof SIZE_MAP;

export interface CPFenceSecuredBadgeProps {
  size?: CPFenceSecuredBadgeSize;
  /** When true, wraps the image in a link to /web-hosting. */
  linkToHosting?: boolean;
  /** When true, wraps the image in an external link to cpfence.app. */
  linkToCpfence?: boolean;
  className?: string;
}

/**
 * Official cPFence logo badge for this site.
 * Server-side security on Enhance hosting — not a dashboard product control.
 */
export function CPFenceSecuredBadge({
  size = "sm",
  linkToHosting = false,
  linkToCpfence = false,
  className,
}: CPFenceSecuredBadgeProps) {
  const dims = SIZE_MAP[size];

  const image = (
    <img
      src={BADGE_SRC}
      alt={BADGE_ALT}
      width={dims.width}
      height={dims.height}
      className={cn(dims.className, "select-none")}
      loading="lazy"
      decoding="async"
    />
  );

  // Prefer vendor site when both flags are set (marketing strip).
  if (linkToCpfence) {
    return (
      <a
        href={CPFENCE_URL}
        target="_blank"
        rel="noopener noreferrer"
        title={`${BADGE_TITLE} — cPFence`}
        className={cn(linkClassName, className)}
      >
        {image}
      </a>
    );
  }

  if (linkToHosting) {
    return (
      <Link
        to="/web-hosting"
        title={BADGE_TITLE}
        className={cn(linkClassName, className)}
      >
        {image}
      </Link>
    );
  }

  return (
    <span
      title={BADGE_TITLE}
      className={cn("inline-flex shrink-0 items-center", className)}
    >
      {image}
    </span>
  );
}

export default CPFenceSecuredBadge;
