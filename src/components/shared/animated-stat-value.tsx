import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

type ParsedStat =
  | { kind: "static"; display: string }
  | {
      kind: "numeric";
      prefix: string;
      suffix: string;
      target: number;
      decimals: number;
    };

function parseStatValue(raw: string): ParsedStat {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "—") {
    return { kind: "static", display: trimmed || "—" };
  }

  // Matches any leading currency symbol/code (e.g. "$", "CA$", "kr", "zł")
  // followed by a plain number, so converted display currencies still
  // animate/size like a money value instead of falling back to static text.
  const money = trimmed.match(/^([^\d\s]+)(\d+(?:\.\d+)?)$/);
  if (money) {
    const decimals = money[2].includes(".")
      ? (money[2].split(".")[1]?.length ?? 0)
      : 0;
    return {
      kind: "numeric",
      prefix: money[1],
      suffix: "",
      target: Number(money[2]),
      decimals,
    };
  }

  const approx = trimmed.match(/^(~)(\d+(?:\.\d+)?)([a-zA-Z%]*)$/);
  if (approx) {
    const decimals = approx[2].includes(".")
      ? (approx[2].split(".")[1]?.length ?? 0)
      : 0;
    return {
      kind: "numeric",
      prefix: approx[1],
      suffix: approx[3] ?? "",
      target: Number(approx[2]),
      decimals,
    };
  }

  const generic = trimmed.match(/^(\d+(?:\.\d+)?)([+%a-zA-Z]*)$/);
  if (generic) {
    const decimals = generic[1].includes(".")
      ? (generic[1].split(".")[1]?.length ?? 0)
      : 0;
    return {
      kind: "numeric",
      prefix: "",
      suffix: generic[2] ?? "",
      target: Number(generic[1]),
      decimals,
    };
  }

  return { kind: "static", display: trimmed };
}

function formatNumeric(
  value: number,
  decimals: number,
  prefix: string,
  suffix: string,
): string {
  const fixed =
    decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  return `${prefix}${fixed}${suffix}`;
}

/**
 * Count-up stat value: parses a formatted display string ("$42.80", "14.2%",
 * "12") and animates the numeric portion from zero with rAF. Falls back to the
 * literal string for non-numeric values, and skips animation entirely when
 * `reduced` (prefers-reduced-motion) is true or `active` is false.
 */
export function AnimatedStatValue({
  value,
  reduced,
  active,
  className,
}: {
  value: string;
  reduced: boolean;
  active: boolean;
  className?: string;
}) {
  const parsed = parseStatValue(value);
  const finalDisplay =
    parsed.kind === "static"
      ? parsed.display
      : formatNumeric(
          parsed.target,
          parsed.decimals,
          parsed.prefix,
          parsed.suffix,
        );

  const [display, setDisplay] = useState(() =>
    reduced || parsed.kind === "static"
      ? finalDisplay
      : formatNumeric(0, parsed.decimals, parsed.prefix, parsed.suffix),
  );

  useEffect(() => {
    const next = parseStatValue(value);
    if (next.kind === "static") {
      setDisplay(next.display);
      return;
    }

    const done = formatNumeric(
      next.target,
      next.decimals,
      next.prefix,
      next.suffix,
    );

    if (reduced) {
      setDisplay(done);
      return;
    }

    if (!active) {
      setDisplay(formatNumeric(0, next.decimals, next.prefix, next.suffix));
      return;
    }

    const duration = 1000;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      setDisplay(
        formatNumeric(
          next.target * eased,
          next.decimals,
          next.prefix,
          next.suffix,
        ),
      );
      if (t < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced, active]);

  return (
    <span
      className={cn(
        "break-words leading-tight font-medium tracking-tight tabular-nums",
        className,
      )}
    >
      {display}
    </span>
  );
}
