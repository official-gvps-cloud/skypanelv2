"use client";

import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Globe,
  Shield,
  Terminal,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";

import { IconStack } from "@/components/shared/icon-stack";
import { Button } from "@/components/ui/button";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import {
  HOME_EASE,
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
} from "@/components/home/motion";

type Integration = {
  id: string;
  name: string;
  category: string;
  description: string;
  syncs: string[];
  Icon: LucideIcon;
  /** Shown as connected in the list (platform capability, not a live toggle). */
  connected: boolean;
  ctaLabel: string;
  ctaHref: string;
};

const INTEGRATIONS: Integration[] = [
  {
    id: "enhance",
    name: "Enhance",
    category: "Web Hosting",
    description: `${BRAND_NAME} runs managed sites through Enhance — apps, DNS, mailboxes, and SSL live in the same console as your compute and billing.`,
    syncs: ["Websites & apps", "DNS & SSL", "Mailboxes", "One-click installs"],
    Icon: Globe,
    connected: true,
    ctaLabel: "Explore hosting",
    ctaHref: "/pricing",
  },
  {
    id: "crypto",
    name: "Crypto",
    category: "Payments",
    description:
      "Fund your prepaid wallet with crypto — BTC, ETH, USDC, USDT and more across Ethereum, Base, Polygon, and Tron. Confirmed payments land as credits you spend on hourly VPS, hosting, and egress — no opaque end-of-month invoice.",
    syncs: ["Wallet top-ups", "Capture & credit", "Transaction history", "Org-scoped billing"],
    Icon: Wallet,
    connected: true,
    ctaLabel: "Open billing",
    ctaHref: "/billing",
  },
  {
    id: "ssh",
    name: "SSH",
    category: "Access",
    description:
      "Browser SSH and key management are built in. Open a session from the console, manage keys per org, and keep root access without juggling local clients.",
    syncs: ["Web terminal", "SSH keys", "Session controls", "Root access"],
    Icon: Terminal,
    connected: true,
    ctaLabel: "Manage SSH keys",
    ctaHref: "/ssh",
  },
  {
    id: "cpfence",
    name: "cPFence",
    category: "Protection",
    description:
      "Host-level cPFence protection sits in front of the platform — WAF, malware, DDoS, and IP reputation outside the app, so your workloads stay reachable under attack.",
    syncs: ["Network WAF", "Malware protection", "DDoS mitigation", "IP reputation"],
    Icon: Shield,
    connected: true,
    ctaLabel: "Read security docs",
    ctaHref: "/docs",
  },
];

/** Adapted from @7ovr/integrations-8 (Pro preview) — master-detail directory. */
export function HomeIntegrations() {
  const [activeId, setActiveId] = useState(INTEGRATIONS[0].id);
  const reduced = usePrefersReducedMotion();
  const active = INTEGRATIONS.find((i) => i.id === activeId) ?? INTEGRATIONS[0];
  const ActiveIcon = active.Icon;
  const container = revealContainer(reduced);
  const item = revealItem(reduced);

  return (
    <motion.section
      className="flex w-full items-center justify-center border-b border-border bg-background px-6 py-16 text-foreground md:py-24"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto w-full max-w-5xl">
        <motion.div variants={item} className="flex max-w-xl flex-col">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="relative flex size-2" aria-hidden>
              {!reduced ? (
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/50" />
              ) : null}
              <span className="relative inline-flex size-2 rounded-full bg-primary" />
            </span>
            <span>
              Native{" "}
              <span className="font-medium text-foreground">Integrations</span>
            </span>
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Connect the stack behind {BRAND_NAME}
          </h2>
          <p className="mt-4 text-pretty text-muted-foreground">
            Pick a capability to see what it covers — hosting, payments, access, and
            protection, wired into one console.
          </p>
        </motion.div>

        <motion.div
          variants={item}
          className="mt-10 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"
        >
          <ul className="flex flex-col gap-2">
            {INTEGRATIONS.map((itemRow) => {
              const Icon = itemRow.Icon;
              const selected = itemRow.id === activeId;
              return (
                <li key={itemRow.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveId(itemRow.id)}
                    className={cn(
                      "group flex w-full items-center gap-3 border border-l-2 px-3 py-3 text-left transition-all outline-none hover:bg-muted focus-visible:border-primary/40",
                      selected
                        ? "border-primary/40 border-l-primary bg-muted"
                        : "border-border border-l-transparent hover:border-l-primary/40",
                    )}
                  >
                    <IconStack
                      aria-hidden="true"
                      className="h-11 w-10 shrink-0 text-primary"
                    >
                      <Icon className="size-3.5 text-primary" />
                    </IconStack>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">
                        {itemRow.name}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {itemRow.category}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "grid size-6 shrink-0 place-items-center",
                        itemRow.connected
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-red-500 dark:text-red-400",
                      )}
                      aria-label={
                        itemRow.connected ? "Connected" : "Not connected"
                      }
                    >
                      {itemRow.connected ? (
                        <Check className="size-4" aria-hidden />
                      ) : (
                        <X className="size-4" aria-hidden />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="relative min-h-[22rem] border border-border border-l-2 border-l-primary/30 bg-card p-5 shadow-md shadow-primary/5 sm:p-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={active.id}
                initial={
                  reduced ? false : { opacity: 0, y: 10 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  reduced ? undefined : { opacity: 0, y: -6 }
                }
                transition={{ duration: 0.32, ease: HOME_EASE }}
                className="flex h-full flex-col"
              >
                <div className="flex items-start gap-4">
                  <IconStack
                    aria-hidden="true"
                    className="h-20 w-18 shrink-0 text-primary"
                  >
                    <ActiveIcon className="size-5 text-primary" />
                  </IconStack>
                  <div className="min-w-0 pt-1">
                    <h3 className="text-xl font-semibold tracking-tight">
                      {active.name}
                    </h3>
                    <p className="text-sm text-muted-foreground">{active.category}</p>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  {active.description}
                </p>

                <p className="mt-6 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                  What syncs
                </p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {active.syncs.map((item) => (
                    <li
                      key={item}
                      className="flex items-center gap-2 text-sm text-foreground"
                    >
                      <Check
                        className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                        aria-hidden
                      />
                      {item}
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-8">
                  <Button asChild className="w-full rounded-none sm:w-auto">
                    <Link to={active.ctaHref} className="inline-flex items-center gap-2">
                      {active.ctaLabel}
                      <ArrowRight className="size-4" />
                    </Link>
                  </Button>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </motion.section>
  );
}

export default HomeIntegrations;
