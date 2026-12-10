import { cn } from "@/lib/utils";

/**
 * OrganizationsIllustration
 *
 * Custom-built multi-tenant org/team structure. A central "org" hub card sits
 * on an isometric platform and fans out to three tenant nodes (teams), each
 * with an avatar glyph. Drawn in the same isometric blueprint language as
 * ServerRackIllustration / CloudCircuitIllustration — brand `--primary`
 * accents on a hex backdrop, neutrals from the theme tokens, motion gated
 * behind `prefers-reduced-motion` via the `.illus-*` classes in
 * src/styles/home.css.
 */
export default function OrganizationsIllustration({ className }: { className?: string }) {
  return (
    <div className={cn("relative aspect-[4/3] w-full select-none", className)} aria-hidden="true">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,color-mix(in oklab, var(--primary) 16%, transparent),transparent_65%)] blur-2xl" />

      <svg
        viewBox="0 0 480 360"
        className="h-full w-full overflow-visible"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="org-hex" width="28" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M14 0 L28 8 L28 24 L14 32 L0 24 L0 8 Z"
              fill="none"
              stroke="var(--border)"
              strokeWidth="0.6"
              opacity="0.5"
            />
          </pattern>
          <linearGradient id="org-platform" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--card)" />
            <stop offset="1" stopColor="var(--background)" />
          </linearGradient>
          <linearGradient id="org-card" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--muted)" />
            <stop offset="1" stopColor="var(--card)" />
          </linearGradient>
          <linearGradient id="org-accent" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--primary)" />
            <stop offset="1" stopColor="color-mix(in oklab, var(--primary) 40%, transparent)" />
          </linearGradient>
        </defs>

        <rect x="0" y="0" width="480" height="360" fill="url(#org-hex)" opacity="0.7" />

        {/* Connector traces fanning from the central org hub to the three tenant nodes */}
        <g stroke="color-mix(in oklab, var(--primary) 55%, transparent)" strokeWidth="1.4" fill="none" className="illus-trace">
          <path d="M240 172 L120 100" />
          <path d="M240 172 L360 100" style={{ animationDelay: "0.4s" }} />
          <path d="M240 200 L240 260" style={{ animationDelay: "0.8s" }} />
        </g>
        <g fill="var(--primary)" className="illus-node">
          <circle cx="120" cy="100" r="3" />
          <circle cx="360" cy="100" r="3" />
          <circle cx="240" cy="260" r="3" />
        </g>

        {/* ── Isometric platform under the central org card ── */}
        <ellipse cx="240" cy="232" rx="120" ry="26" fill="color-mix(in oklab, var(--primary) 10%, transparent)" />
        <path
          d="M240 248 L140 206 L240 164 L340 206 Z"
          fill="url(#org-platform)"
          stroke="var(--border)"
          strokeWidth="1"
        />
        {/* platform trace lines */}
        <g stroke="color-mix(in oklab, var(--primary) 35%, transparent)" strokeWidth="0.75" fill="none">
          <path d="M180 212 L220 196 M260 196 L300 212 M200 224 L240 208 M240 208 L280 224" />
        </g>

        {/* ── Central org card (isometric box) ── */}
        <g className="illus-float">
          {/* right face */}
          <path
            d="M240 180 L312 152 L312 118 L240 146 Z"
            fill="var(--card)"
            stroke="var(--border)"
            strokeWidth="1"
          />
          {/* left face */}
          <path
            d="M240 180 L168 152 L168 118 L240 146 Z"
            fill="var(--muted)"
            stroke="var(--border)"
            strokeWidth="1"
          />
          {/* top face */}
          <path
            d="M240 146 L168 118 L240 90 L312 118 Z"
            fill="url(#org-card)"
            stroke="var(--border)"
            strokeWidth="1"
          />
          {/* accent stripe across the top */}
          <path
            d="M240 146 L168 118 L240 90 L312 118"
            fill="none"
            stroke="url(#org-accent)"
            strokeWidth="1.2"
            opacity="0.9"
          />
          {/* "Org" monogram dot grid on the top face */}
          <g fill="var(--primary)" className="illus-led">
            <circle cx="222" cy="128" r="2.4" />
            <circle cx="240" cy="120" r="2.4" style={{ animationDelay: "0.2s" }} />
            <circle cx="258" cy="128" r="2.4" style={{ animationDelay: "0.4s" }} />
            <circle cx="240" cy="136" r="2.4" style={{ animationDelay: "0.6s" }} />
            <circle cx="222" cy="144" r="2.4" style={{ animationDelay: "0.8s" }} />
            <circle cx="258" cy="144" r="2.4" style={{ animationDelay: "1.0s" }} />
          </g>
          {/* front label bar on left face */}
          <path
            d="M180 138 L240 114 L240 122 L180 146 Z"
            fill="color-mix(in oklab, var(--primary) 18%, transparent)"
            stroke="color-mix(in oklab, var(--primary) 50%, transparent)"
            strokeWidth="0.75"
          />
        </g>

        {/* ── Tenant node: top-left (team) ── */}
        <g transform="translate(120, 100)">
          <g className="illus-float" style={{ animationDelay: "0.3s" }}>
            <ellipse cx="0" cy="6" rx="34" ry="14" fill="var(--card)" stroke="color-mix(in oklab, var(--primary) 50%, transparent)" strokeWidth="1" />
            <ellipse cx="0" cy="0" rx="34" ry="14" fill="var(--muted)" stroke="var(--primary)" strokeWidth="1" />
            {/* avatar circle */}
            <circle cx="-12" cy="0" r="7" fill="color-mix(in oklab, var(--primary) 20%, transparent)" stroke="var(--primary)" strokeWidth="1.2" />
            <circle cx="-12" cy="-2" r="2.4" fill="var(--primary)" />
            <path d="M-17 3 q4 -3 10 0" stroke="var(--primary)" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            {/* "team" rows */}
            <path d="M2 -2 H22" stroke="color-mix(in oklab, var(--primary) 70%, transparent)" strokeWidth="1.2" strokeLinecap="round" />
            <path d="M2 2 H18" stroke="color-mix(in oklab, var(--primary) 50%, transparent)" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        </g>

        {/* ── Tenant node: top-right (org branch) ── */}
        <g transform="translate(360, 100)">
          <g className="illus-float" style={{ animationDelay: "0.6s" }}>
            <ellipse cx="0" cy="6" rx="34" ry="14" fill="var(--card)" stroke="color-mix(in oklab, var(--primary) 50%, transparent)" strokeWidth="1" />
            <ellipse cx="0" cy="0" rx="34" ry="14" fill="var(--muted)" stroke="var(--primary)" strokeWidth="1" />
            {/* building glyph */}
            <path d="M-16 -6 H-2 V6 H-16 Z" fill="color-mix(in oklab, var(--primary) 18%, transparent)" stroke="var(--primary)" strokeWidth="1.2" />
            <path d="M-12 -3 H-10 M-12 0 H-10 M-12 3 H-10" stroke="var(--primary)" strokeWidth="1" />
            <path d="M-2 -6 L8 -10 V6 H-2 Z" fill="color-mix(in oklab, var(--primary) 18%, transparent)" stroke="var(--primary)" strokeWidth="1.2" />
            <path d="M1 -6 H3 M1 -2 H3 M1 2 H3" stroke="var(--primary)" strokeWidth="1" />
          </g>
        </g>

        {/* ── Tenant node: bottom (member) ── */}
        <g transform="translate(240, 260)">
          <g className="illus-float" style={{ animationDelay: "0.9s" }}>
            <ellipse cx="0" cy="6" rx="38" ry="14" fill="var(--card)" stroke="color-mix(in oklab, var(--primary) 50%, transparent)" strokeWidth="1" />
            <ellipse cx="0" cy="0" rx="38" ry="14" fill="var(--muted)" stroke="var(--primary)" strokeWidth="1" />
            {/* three small avatar dots */}
            <circle cx="-14" cy="0" r="4" fill="var(--primary)" />
            <circle cx="0" cy="0" r="4" fill="color-mix(in oklab, var(--primary) 60%, transparent)" />
            <circle cx="14" cy="0" r="4" fill="color-mix(in oklab, var(--primary) 30%, transparent)" />
            <path d="M-22 6 H22" stroke="color-mix(in oklab, var(--primary) 50%, transparent)" strokeWidth="1" strokeDasharray="2 2" />
          </g>
        </g>
      </svg>
    </div>
  );
}
