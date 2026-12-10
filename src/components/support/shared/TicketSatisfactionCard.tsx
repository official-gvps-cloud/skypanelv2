import { useState } from "react";
import { Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { SupportTicket } from "@/types/support";

const SCORES = [1, 2, 3, 4, 5] as const;

export function isCsatPromptVisible(ticket: Pick<SupportTicket, "status" | "csat_submitted_at">): boolean {
  return ticket.status === "closed" && !ticket.csat_submitted_at;
}

interface TicketSatisfactionCardProps {
  ticket: Pick<
    SupportTicket,
    "status" | "csat_score" | "csat_comment" | "csat_submitted_at"
  >;
  /** When omitted, the card is display-only (admin rail). */
  onSubmit?: (score: number, comment?: string) => Promise<void> | void;
  isSubmitting?: boolean;
  className?: string;
}

export function TicketSatisfactionCard({
  ticket,
  onSubmit,
  isSubmitting = false,
  className,
}: TicketSatisfactionCardProps) {
  const [score, setScore] = useState<number | null>(ticket.csat_score ?? null);
  const [comment, setComment] = useState(ticket.csat_comment ?? "");
  const submitted = Boolean(ticket.csat_submitted_at);
  const canPrompt = ticket.status === "closed" && !submitted && Boolean(onSubmit);

  if (ticket.status !== "closed" && !submitted) {
    return null;
  }

  const handleSubmit = async () => {
    if (!onSubmit || score == null) return;
    await onSubmit(score, comment.trim() || undefined);
  };

  return (
    <div
      className={cn(
        "space-y-3 rounded-lg border border-border bg-card p-4 border-l-2 border-l-primary/40",
        className,
      )}
    >
      <div>
        <p className="text-sm font-medium text-foreground">
          {submitted ? "Satisfaction rating" : "How did we do?"}
        </p>
        <p className="text-xs text-muted-foreground">
          {submitted
            ? "Thanks — this rating is locked in."
            : "Closed tickets can be rated once, from 1 (poor) to 5 (excellent)."}
        </p>
      </div>
      <div className="flex items-center gap-1">
        {SCORES.map((value) => {
          const active = (score ?? 0) >= value;
          return (
            <button
              key={value}
              type="button"
              disabled={submitted || !canPrompt || isSubmitting}
              aria-label={`Rate ${value} of 5`}
              onClick={() => setScore(value)}
              className={cn(
                "inline-flex size-8 items-center justify-center transition-colors",
                canPrompt && !submitted
                  ? "hover:bg-primary/10"
                  : "cursor-default",
              )}
            >
              <Star
                className={cn(
                  "size-4",
                  active
                    ? "fill-primary text-primary"
                    : "text-muted-foreground",
                )}
              />
            </button>
          );
        })}
        {score != null && (
          <span className="ml-2 text-xs tabular-nums text-muted-foreground">
            {score}/5
          </span>
        )}
      </div>
      {submitted && ticket.csat_comment ? (
        <p className="text-sm text-foreground">{ticket.csat_comment}</p>
      ) : null}
      {canPrompt && (
        <>
          <Textarea
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Optional comment"
            className="resize-none"
            disabled={isSubmitting}
            maxLength={2000}
          />
          <Button
            size="sm"
            onClick={() => void handleSubmit()}
            disabled={score == null || isSubmitting}
          >
            {isSubmitting ? "Submitting…" : "Submit rating"}
          </Button>
        </>
      )}
    </div>
  );
}
