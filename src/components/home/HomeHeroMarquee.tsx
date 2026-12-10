import { cn } from "@/lib/utils";

const DEFAULT_MARQUEE = ["prepaid wallet", "organizations"];

/**
 * Bottom edge-of-hero trust strip. The track loops at translateX(-50%), so
 * each half must stay wider than the viewport or blank gaps scroll through.
 * Repeat the base until a half has 12+ items (~2500px), then double it for
 * the seamless loop.
 */
export function HomeHeroMarquee({
  marquee,
  reduced,
  className,
}: {
  marquee?: string[];
  reduced: boolean;
  className?: string;
}) {
  const marqueeBase = marquee && marquee.length > 0 ? marquee : DEFAULT_MARQUEE;
  const marqueeRepetitions = Math.max(2, Math.ceil(12 / marqueeBase.length));
  const marqueeHalf = Array.from({ length: marqueeRepetitions }, () => marqueeBase).flat();
  const marqueeItems = [...marqueeHalf, ...marqueeHalf];

  return (
    <div
      className={cn(
        "home-marquee relative z-10 border-t border-border/70 bg-background/50 py-3 backdrop-blur-sm",
        reduced && "overflow-x-auto",
        className,
      )}
      aria-hidden={reduced ? undefined : true}
    >
      {reduced ? (
        <p className="px-6 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {marqueeBase.join(" · ")}
        </p>
      ) : (
        <div className="home-marquee__track">
          {marqueeItems.map((item, i) => (
            <span
              key={`${item}-${i}`}
              className="shrink-0 text-xs font-medium tracking-wide text-muted-foreground uppercase"
            >
              {item}
              <span className="mx-6 text-muted-foreground/50">/</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default HomeHeroMarquee;
