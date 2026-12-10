import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { formatDistanceToNow } from "date-fns";
import { AlertCircle, GitCommitHorizontal, Sparkles } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { IconStack } from "@/components/shared/icon-stack";
import MarketingPageShell from "@/components/MarketingPageShell";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import {
  Timeline,
  TimelineItem,
  TimelineHeader,
  TimelineDate,
  TimelineTitle,
  TimelineIndicator,
  TimelineSeparator,
  TimelineContent,
} from "@/components/shared/timeline";
import { Badge } from "@/components/ui/badge";
import { BRAND_NAME } from "@/lib/brand";
import { apiClient } from "@/lib/api";
import type { ChangelogResponse, ChangelogEntry } from "@/types/changelog";

/* ─── Type → ReUI Badge variant + indicator color ─────────────────────── */

const TYPE_BADGE_VARIANT: Record<
  string,
  { variant: "success-light" | "warning-light" | "info-light" | "destructive-light" | "primary-light" | "outline"; indicator: string }
> = {
  feat: { variant: "success-light", indicator: "bg-success" },
  fix: { variant: "warning-light", indicator: "bg-warning" },
  perf: { variant: "info-light", indicator: "bg-info" },
  security: { variant: "destructive-light", indicator: "bg-destructive" },
  refactor: { variant: "primary-light", indicator: "bg-primary" },
  improvement: { variant: "primary-light", indicator: "bg-primary" },
};

const DEFAULT_BADGE = { variant: "outline" as const, indicator: "bg-muted-foreground/40" };

function badgeFor(type: string | null) {
  return (type && TYPE_BADGE_VARIANT[type]) || DEFAULT_BADGE;
}

export default function Changelog() {
  const [entries, setEntries] = useState<ChangelogEntry[]>([]);
  const [generated, setGenerated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchChangelog = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const data = await apiClient.get<ChangelogResponse>("/changelog?limit=20");
        setEntries(data.entries);
        setGenerated(data.generated);
      } catch (err) {
        console.error("Failed to fetch changelog:", err);
        setError(err instanceof Error ? err.message : "Failed to load changelog");
      } finally {
        setIsLoading(false);
      }
    };
    fetchChangelog();
  }, []);

  return (
    <MarketingPageShell background="aurora">
      {/* ── Hero (matches FAQ/Contact/About pattern) ── */}
      <section className="relative overflow-hidden border-b border-border/40 pt-[var(--topbar-height,5rem)]">
        <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
          </div>
        <div className="home-orb home-orb--1" aria-hidden="true" />
        <div className="home-orb home-orb--2" aria-hidden="true" />
        <div className="home-orb home-orb--3" aria-hidden="true" />
        <div className="home-grid-mask absolute inset-0 z-[1]" aria-hidden="true" />

        <div className="relative z-[2] mx-auto max-w-7xl px-4 pb-20 pt-24 sm:px-6 lg:px-8 lg:pb-24 lg:pt-28">
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65 }}
            className="space-y-8"
          >
            <MarketingHero
              eyebrow={
                <Badge
                  variant="primary-light"
                  radius="full"
                  size="xl"
                  className="home-shimmer-badge w-fit px-4 py-1.5"
                >
                  <Sparkles className="mr-2 h-3.5 w-3.5" />
                  Release notes
                </Badge>
              }
              title="Changelog"
              subtitle={`Every improvement, fix, and change to ${BRAND_NAME}, summarized automatically from our engineering commits. New entries appear here within minutes of shipping.`}
            />
          </motion.div>
        </div>
      </section>

      {/* ── Entries ── */}
      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Couldn’t load the changelog</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : isLoading ? (
            <div className="space-y-6">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex gap-6">
                  <Skeleton className="mt-1 h-4 w-4 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-3">
                    <div className="flex gap-2">
                      <Skeleton className="h-5 w-20 rounded-full" />
                      <Skeleton className="h-5 w-24 rounded-full" />
                    </div>
                    <Skeleton className="h-5 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <GitCommitHorizontal className="size-5 text-primary" />
              </IconStack>
              <p className="text-lg font-medium text-foreground">No changes yet</p>
              <p className="text-sm text-muted-foreground">
                Changelog entries will appear here as soon as we ship.
              </p>
            </div>
          ) : (
            <>
              {!generated && (
                <p className="mb-8 text-center text-xs text-muted-foreground">
                  Showing parsed commit summaries. AI-generated notes will appear
                  once the summarizer finishes processing.
                </p>
              )}
              <Timeline defaultValue={999}>
                {entries.map((entry, index) => {
                  const badge = badgeFor(entry.type);
                  return (
                    <TimelineItem key={entry.sha} step={index + 1}>
                      <TimelineHeader>
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <Badge variant={badge.variant} radius="full" size="default">
                            {entry.typeLabel}
                          </Badge>
                          {entry.scope && (
                            <Badge
                              variant="outline"
                              radius="full"
                              className="font-mono text-xs text-muted-foreground"
                            >
                              {entry.scope}
                            </Badge>
                          )}
                          {entry.summarySource === "fallback" && (
                            <span className="text-[10px] uppercase tracking-wide text-muted-foreground/60">
                              Auto-parsed
                            </span>
                          )}
                        </div>
                        <TimelineDate className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                          {formatDistanceToNow(new Date(entry.date), { addSuffix: true })}
                        </TimelineDate>
                        <TimelineTitle className="text-base leading-snug font-semibold tracking-tight">
                          {entry.summarySource === "ai" ? entry.summary : entry.subject}
                        </TimelineTitle>
                      </TimelineHeader>
                      <TimelineIndicator className={`border-transparent ${badge.indicator}`} />
                      <TimelineSeparator className="bg-border" />
                      <TimelineContent>
                        {entry.summarySource === "ai" && (
                          <p className="mb-3 leading-relaxed text-foreground/90">{entry.summary}</p>
                        )}

                        {/* Raw commit context — collapsible only when a body exists */}
                        {entry.body ? (
                          <details className="group/details mb-3">
                            <summary className="cursor-pointer list-none font-mono text-xs text-muted-foreground transition-colors hover:text-foreground">
                              <span className="inline-flex items-center gap-1">
                                <span className="transition-transform group-open/details:rotate-90">›</span>
                                {entry.rawTitle}
                              </span>
                            </summary>
                            <pre className="mt-2 whitespace-pre-wrap break-words border-l-2 border-border pl-3 font-mono text-xs leading-relaxed text-muted-foreground/80">
                              {entry.body}
                            </pre>
                          </details>
                        ) : (
                          <div className="mb-3 font-mono text-xs text-muted-foreground">
                            {entry.rawTitle}
                          </div>
                        )}

                        {/* Footer: author · short SHA */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            {entry.author.avatarUrl ? (
                              <img
                                src={entry.author.avatarUrl}
                                alt={entry.author.username}
                                className="h-5 w-5 rounded-full ring-1 ring-border"
                              />
                            ) : null}
                            <span className="font-medium text-foreground/80">
                              {entry.author.username}
                            </span>
                          </span>
                          <span aria-hidden>·</span>
                          <code className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {entry.shortSha}
                          </code>
                        </div>
                      </TimelineContent>
                    </TimelineItem>
                  );
                })}
              </Timeline>
            </>
          )}
        </div>
</section>
    </MarketingPageShell>
  );
}
