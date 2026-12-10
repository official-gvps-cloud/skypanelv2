import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { RiSparkling2Line } from "@remixicon/react";

import { Logo } from "@/components/Logo";
import { APP_PLATFORM_NAME, BRAND_NAME } from "@/lib/brand";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { cn } from "@/lib/utils";

/** OTP layout helpers still live in auth.css */
import "@/styles/auth.css";

export interface AuthPanelCopy {
  badge?: string;
  headline?: string;
  body?: string;
}

const DEFAULT_PANEL: Required<AuthPanelCopy> = {
  badge: "Cloud infrastructure you control",
  headline: "Deploy VPS and hosting that ships with you.",
  body: "Prepaid wallets, hourly billing, and a control plane for VPS, volumes, and shared hosting — built for teams that need reliability without the lock-in.",
};

/**
 * Default marketing-panel copy follows the admin feature toggles, same as
 * the homepage hero: with VPS disabled the panel must not advertise it.
 * Until all three product flags resolve we keep the long-standing default
 * so the panel never flashes copy for the wrong product.
 */
function useProductPanelCopy(): Required<AuthPanelCopy> {
  const { data: vpsStatus } = useVpsProductStatus();
  const { data: hostingStatus } = useHostingStatus();
  const { data: platformStatus } = usePlatformStatus();

  return useMemo(() => {
    if (!vpsStatus || !hostingStatus || !platformStatus) return DEFAULT_PANEL;

    if (vpsStatus.enabled) return DEFAULT_PANEL;
    if (hostingStatus.enabled) {
      return {
        badge: DEFAULT_PANEL.badge,
        headline: "Sites, mail, and DNS that ship with you.",
        body: "Prepaid wallets, clear monthly billing, and a control plane for Enhance-backed sites, apps, and mail — built for teams that need reliability without the lock-in.",
      };
    }
    if (platformStatus.enabled) {
      return {
        badge: DEFAULT_PANEL.badge,
        headline: "Dedicated Docker hosts that ship with you.",
        body: `${APP_PLATFORM_NAME} is a managed Docker host with Caddy and GitHub deploys — monthly prepaid from the wallet, cancel at period end.`,
      };
    }
    return {
      badge: DEFAULT_PANEL.badge,
      headline: "One console for your workspace.",
      body: `Organizations, prepaid billing, and support on ${BRAND_NAME} — built for teams that need reliability without the lock-in.`,
    };
  }, [vpsStatus, hostingStatus, platformStatus]);
}

interface AuthShellProps {
  children: ReactNode;
  /** Override marketing panel copy (status pages, etc.) */
  panel?: AuthPanelCopy;
  /** Fullscreen overlays (loading). Rendered outside the split grid. */
  overlay?: ReactNode;
  className?: string;
}

/**
 * Product auth shell adapted from @7ovr/auth-4.
 * Form column left, branded grid panel right. No canvas / terminal chrome.
 */
export function AuthShell({
  children,
  panel,
  overlay,
  className,
}: AuthShellProps) {
  const defaults = useProductPanelCopy();
  const copy = {
    badge: panel?.badge ?? defaults.badge,
    headline: panel?.headline ?? defaults.headline,
    body: panel?.body ?? defaults.body,
  };
  const year = new Date().getFullYear();
  const [isPanelHovering, setIsPanelHovering] = useState(false);

  function handlePanelMouseMove(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty(
      "--spot-x",
      `${event.clientX - rect.left}px`,
    );
    event.currentTarget.style.setProperty(
      "--spot-y",
      `${event.clientY - rect.top}px`,
    );
  }

  return (
    <>
      <section
        className={cn(
          "grid min-h-svh w-full grid-cols-1 bg-background text-foreground md:grid-cols-2",
          className,
        )}
      >
        <div className="flex items-center justify-center px-6 py-12 sm:px-10">
          <div className="flex w-full max-w-sm flex-col gap-8">
            <Link
              to="/"
              className="inline-flex items-center gap-2.5 text-foreground transition-opacity hover:opacity-80"
              aria-label={`${BRAND_NAME} home`}
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 ring-1 ring-primary/20">
                <Logo size="sm" />
              </div>
              <span className="text-lg font-semibold tracking-tight">
                {BRAND_NAME}
              </span>
            </Link>

            {children}
          </div>
        </div>

        <div
          className="relative hidden overflow-hidden border-l border-border bg-muted/30 text-foreground md:block"
          onMouseMove={handlePanelMouseMove}
          onMouseEnter={() => setIsPanelHovering(true)}
          onMouseLeave={() => setIsPanelHovering(false)}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 [background-image:linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [background-size:40px_40px] opacity-60"
          />
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 [background-image:linear-gradient(to_right,var(--primary)_1px,transparent_1px),linear-gradient(to_bottom,var(--primary)_1px,transparent_1px)] [background-size:40px_40px] transition-opacity duration-300",
              isPanelHovering ? "opacity-70" : "opacity-0",
            )}
            style={{
              maskImage:
                "radial-gradient(220px circle at var(--spot-x, 50%) var(--spot-y, 50%), black, transparent 70%)",
              WebkitMaskImage:
                "radial-gradient(220px circle at var(--spot-x, 50%) var(--spot-y, 50%), black, transparent 70%)",
            }}
          />
          <div
            aria-hidden="true"
            className="absolute -top-24 -right-24 size-80 rounded-full bg-primary/15 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="absolute -bottom-32 -left-16 size-96 rounded-full bg-primary/10 blur-3xl"
          />

          <div className="relative flex h-full flex-col justify-between p-12">
            <div />

            <div className="max-w-md">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                <RiSparkling2Line className="size-3.5" aria-hidden="true" />
                {copy.badge}
              </span>
              <h2 className="mt-6 text-4xl leading-tight font-bold tracking-tight text-foreground">
                {copy.headline}
              </h2>
              <p className="mt-4 text-base text-muted-foreground">{copy.body}</p>
            </div>

            <p className="text-sm text-muted-foreground">
              &copy; {year} {BRAND_NAME}. All rights reserved.
            </p>
          </div>
        </div>
      </section>

      {overlay}
    </>
  );
}

interface AuthFormHeaderProps {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}

/** Title + description matching auth-4 CardHeader typography. */
export function AuthFormHeader({
  title,
  description,
  children,
}: AuthFormHeaderProps) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {description ? (
        <p className="text-sm text-muted-foreground">{description}</p>
      ) : null}
      {children}
    </div>
  );
}

interface AuthFormFooterProps {
  children: ReactNode;
}

/** Centered footer line under the form. */
export function AuthFormFooter({ children }: AuthFormFooterProps) {
  return (
    <div className="text-center text-sm text-muted-foreground [&_a]:font-medium [&_a]:text-primary [&_a:hover]:underline">
      {children}
    </div>
  );
}
