import { cn } from "@/lib/utils";

/**
 * ServerRackIllustration
 *
 * Custom-built isometric VPS/cloud-server illustration (drawn from scratch).
 * Composed entirely from the brand-driven `--primary` token plus neutrals
 * (`--card`/`--muted`/`--border`/`--background`) so it tracks the configurable
 * theme color in light/dark. Heatsinks, traces and drive activity LEDs glow
 * with `--primary`, and a hexagonal circuit backdrop fades behind it.
 *
 * All motion is gated behind `prefers-reduced-motion` via the
 * `.illus-anim` classes defined in src/styles/home.css.
 */
export default function ServerRackIllustration({ className }: { className?: string }) {
  return (
    <div className={cn("relative aspect-[4/3] w-full select-none", className)} aria-hidden="true">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,color-mix(in oklab, var(--primary) 16%, transparent),transparent_65%)] blur-2xl" />

      <svg
        viewBox="0 0 480 360"
        className="h-full w-full overflow-visible"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Hex grid backdrop */}
          <pattern id="rack-hex" width="28" height="32" patternUnits="userSpaceOnUse" patternTransform="scale(1)">
            <path
              d="M14 0 L28 8 L28 24 L14 32 L0 24 L0 8 Z"
              fill="none"
              stroke="var(--border)"
              strokeWidth="0.6"
              opacity="0.5"
            />
          </pattern>

          <linearGradient id="rack-top" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--card)" />
            <stop offset="1" stopColor="var(--muted)" />
          </linearGradient>
          <linearGradient id="rack-left" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--muted)" />
            <stop offset="1" stopColor="var(--background)" />
          </linearGradient>
          <linearGradient id="rack-right" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--card)" />
            <stop offset="1" stopColor="var(--muted)" />
          </linearGradient>
          <linearGradient id="rack-accent" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--primary)" />
            <stop offset="1" stopColor="color-mix(in oklab, var(--primary) 40%, transparent)" />
          </linearGradient>
        </defs>

        {/* Hex backdrop */}
        <rect x="0" y="20" width="480" height="320" fill="url(#rack-hex)" opacity="0.7" />

        {/* Circuit traces fanning out below the unit */}
        <g stroke="color-mix(in oklab, var(--primary) 55%, transparent)" strokeWidth="1.4" fill="none" className="illus-trace">
          <path d="M150 300 L110 320 L40 320" />
          <path d="M210 312 L180 332 L96 332" />
          <path d="M330 300 L380 322 L452 322" />
          <path d="M278 312 L320 336 L420 336" />
        </g>
        <g fill="var(--primary)" className="illus-node">
          <circle cx="40" cy="320" r="3" />
          <circle cx="96" cy="332" r="3" />
          <circle cx="452" cy="322" r="3" />
          <circle cx="420" cy="336" r="3" />
        </g>

        {/* ── Isometric 2U chassis ── */}
        {/* Drop shadow */}
        <ellipse cx="240" cy="300" rx="170" ry="34" fill="color-mix(in oklab, var(--primary) 12%, transparent)" />

        {/* Right side face */}
        <path d="M240 268 L408 220 L408 158 L240 206 Z" fill="url(#rack-right)" stroke="var(--border)" strokeWidth="1" />
        {/* Left side face */}
        <path d="M240 268 L72 220 L72 158 L240 206 Z" fill="url(#rack-left)" stroke="var(--border)" strokeWidth="1" />
        {/* Top face */}
        <path d="M240 206 L72 158 L240 110 L408 158 Z" fill="url(#rack-top)" stroke="var(--border)" strokeWidth="1" />

        {/* ── Top: heatsinks + components ── */}
        <g>
          {/* Heatsink fins (3 banks) */}
          {[0, 1, 2].map((bank) => {
            const ox = 150 + bank * 56;
            const oy = 158 - bank * -0 + (bank * 16);
            return (
              <g key={bank} transform={`translate(${ox - bank * 8}, ${oy - 4})`}>
                {[0, 1, 2, 3, 4].map((f) => (
                  <path
                    key={f}
                    d={`M${f * 7} 0 L${f * 7 + 28} -8 L${f * 7 + 28} -2 L${f * 7} 6 Z`}
                    fill="color-mix(in oklab, var(--primary) 85%, transparent)"
                    stroke="var(--primary)"
                    strokeWidth="0.5"
                  />
                ))}
              </g>
            );
          })}

          {/* CPU block (center) */}
          <path d="M214 150 L266 135 L298 145 L246 160 Z" fill="var(--muted)" stroke="var(--border)" strokeWidth="1" />
          <path d="M226 150 L262 139 L282 145 L246 156 Z" fill="var(--card)" stroke="color-mix(in oklab, var(--primary) 40%, transparent)" strokeWidth="0.75" />

          {/* RAM sticks */}
          {[0, 1, 2].map((r) => (
            <path
              key={r}
              d={`M${110 + r * 14} ${184 - r * 4} L${146 + r * 14} ${172 - r * 4} L${150 + r * 14} ${174 - r * 4} L${114 + r * 14} ${186 - r * 4} Z`}
              fill="color-mix(in oklab, var(--primary) 18%, transparent)"
              stroke="color-mix(in oklab, var(--primary) 40%, transparent)"
              strokeWidth="0.75"
            />
          ))}
        </g>

        {/* ── Front bezel (left face): drive bays + activity LEDs ── */}
        <g>
          {/* status panel */}
          <rect x="86" y="172" width="22" height="14" rx="2" fill="var(--background)" stroke="var(--border)" strokeWidth="0.75" transform="skewY(16)" />
          {/* drive bays — 2 rows x 4 */}
          {[0, 1].map((row) =>
            [0, 1, 2, 3].map((col) => {
              const x = 96 + col * 36;
              const baseY = 178 + row * 22;
              const idx = row * 4 + col;
              return (
                <g key={`${row}-${col}`} transform={`translate(${x}, ${baseY}) skewY(16)`}>
                  <rect width="30" height="18" rx="2" fill="var(--card)" stroke="var(--border)" strokeWidth="0.75" />
                  <rect x="3" y="4" width="18" height="10" rx="1" fill="var(--muted)" />
                  {/* activity LED */}
                  <circle
                    cx="25"
                    cy="9"
                    r="2"
                    fill="var(--primary)"
                    className="illus-led"
                    style={{ animationDelay: `${idx * 0.22}s` }}
                  />
                </g>
              );
            }),
          )}
        </g>

        {/* ── Right face: vents + accent stripe ── */}
        <g>
          <path d="M252 214 L396 173 L396 178 L252 219 Z" fill="url(#rack-accent)" opacity="0.9" />
          {[0, 1, 2, 3, 4, 5].map((v) => (
            <path
              key={v}
              d={`M${262 + v * 22} ${224 + v * 0} L${300 + v * 22} ${213} L${300 + v * 22} ${231} L${262 + v * 22} ${242} Z`}
              fill="color-mix(in oklab, var(--primary) 10%, transparent)"
              stroke="var(--border)"
              strokeWidth="0.5"
              transform="translate(0,-4)"
            />
          ))}
        </g>

        {/* Edge highlights */}
        <path d="M240 110 L408 158" stroke="color-mix(in oklab, var(--primary) 35%, transparent)" strokeWidth="1" />
        <path d="M240 110 L72 158" stroke="color-mix(in oklab, var(--primary) 25%, transparent)" strokeWidth="1" />
      </svg>
    </div>
  );
}
