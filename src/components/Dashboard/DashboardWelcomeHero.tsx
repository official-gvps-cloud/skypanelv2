import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Wallet } from "lucide-react";

import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { Button } from "@/components/ui/button";
import { fadeUpItem } from "./motion";
import { compactLedgerValue } from "@/lib/billingUtils";
import { walletRunway } from "@/lib/serviceRunway";

interface DashboardWelcomeHeroProps {
  firstName?: string | null;
  walletBalance: number | null;
  canViewBilling: boolean;
  canManageBilling: boolean;
  vpsCount: number;
  hostingCount: number;
  platformCount: number;
  hourlyBurn: number;
}

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function DashboardWelcomeHero({
  firstName,
  walletBalance,
  canViewBilling,
  canManageBilling,
  vpsCount,
  hostingCount,
  platformCount,
  hourlyBurn,
}: DashboardWelcomeHeroProps) {
  const reduced = usePrefersReducedMotion();
  const { formatLedgerHourly } = useMoneyFormat();
  const name = firstName?.trim() || "there";
  const greeting = greetingForHour(new Date().getHours());
  const serviceCount = vpsCount + hostingCount + platformCount;
  const wallet =
    walletBalance != null
      ? compactLedgerValue(formatLedgerHourly(walletBalance))
      : null;
  const runway =
    walletBalance != null ? walletRunway(walletBalance, hourlyBurn) : null;

  return (
    <motion.section
      variants={fadeUpItem(reduced)}
      className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-5 ring-1 ring-foreground/10 sm:p-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Client area
          </p>
          <p className="text-2xl font-semibold tracking-tight text-foreground">
            {greeting}, {name}
          </p>
          <p className="text-sm text-muted-foreground">
            {serviceCount === 0
              ? "No services on this organization yet."
              : `${serviceCount} service${serviceCount === 1 ? "" : "s"} on this organization.`}
          </p>
        </div>

        {canViewBilling && wallet ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[10rem] rounded-lg border border-border bg-muted/30 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Wallet className="size-3" aria-hidden="true" />
                Wallet
              </div>
              <p
                className="mt-1 text-lg font-semibold tabular-nums text-foreground"
                title={wallet.valueTitle}
              >
                {wallet.value}
              </p>
              {runway ? (
                <p className="mt-0.5 text-xs text-muted-foreground">{runway.text}</p>
              ) : null}
            </div>
            {canManageBilling ? (
              <Button size="sm" asChild>
                <Link to="/billing">
                  Add credit
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </motion.section>
  );
}
