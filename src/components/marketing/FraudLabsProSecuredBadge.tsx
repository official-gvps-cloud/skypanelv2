import { cn } from "@/lib/utils";

const SEAL_SRC =
  "https://cdn.fraudlabspro.com/assets/img/secured-seals/seal.png?ref=30138";
const SEAL_HREF =
  "https://www.fraudlabspro.com/?ref=30138#secured-seal-1";
const SEAL_ALT = "FraudLabs Pro Prevents Fraud for Digital Businesses";
const SEAL_TITLE = "FraudLabs Pro Prevents Fraud for Digital Businesses";

/** Native seal is square (~125×125). Keep explicit dimensions to reduce CLS. */
const SIZE_MAP = {
  /** Footer / compact trust placement — matches cPFence sm height */
  sm: { height: 48, width: 48, className: "h-12 w-auto" },
} as const;

const linkClassName =
  "inline-flex shrink-0 items-center opacity-90 transition-opacity hover:opacity-100";

export type FraudLabsProSecuredBadgeSize = keyof typeof SIZE_MAP;

export interface FraudLabsProSecuredBadgeProps {
  size?: FraudLabsProSecuredBadgeSize;
  className?: string;
}

/**
 * Official FraudLabs Pro secured seal (affiliate referral).
 * Application-level fraud screening at register and wallet funding.
 */
export function FraudLabsProSecuredBadge({
  size = "sm",
  className,
}: FraudLabsProSecuredBadgeProps) {
  const dims = SIZE_MAP[size];

  return (
    <a
      href={SEAL_HREF}
      target="_blank"
      rel="noopener noreferrer"
      title={SEAL_TITLE}
      className={cn(linkClassName, className)}
    >
      <img
        src={SEAL_SRC}
        alt={SEAL_ALT}
        width={dims.width}
        height={dims.height}
        className={cn(dims.className, "select-none")}
        loading="lazy"
        decoding="async"
      />
    </a>
  );
}

export default FraudLabsProSecuredBadge;
