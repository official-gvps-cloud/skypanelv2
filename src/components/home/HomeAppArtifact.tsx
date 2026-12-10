"use client";

import { GitBranch, Layers, Shield } from "lucide-react";

export function HomeAppArtifact() {
  const nodes = [
    { label: "GitHub", hint: "push to deploy", Icon: GitBranch },
    { label: "Docker", hint: "compose on the host", Icon: Layers },
    { label: "Caddy", hint: "TLS on :443", Icon: Shield },
  ];

  return (
    <div className="home-stage-frame relative overflow-hidden p-6 sm:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,color-mix(in_oklab,var(--primary)_16%,transparent),transparent_60%)]"
      />
      <p className="storefront-kicker relative text-muted-foreground">
        Dedicated host
      </p>
      <p className="relative mt-2 text-2xl font-medium tracking-tight sm:text-3xl">
        Agent · Docker · Caddy
      </p>
      <ol className="relative mt-8 grid gap-3">
        {nodes.map(({ label, hint, Icon }, index) => (
          <li
            key={label}
            className="flex items-center gap-4 rounded-[0.5rem] border border-border bg-background/70 px-4 py-3"
          >
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              {String(index + 1).padStart(2, "0")}
            </span>
            <Icon className="size-4 text-primary" aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default HomeAppArtifact;
