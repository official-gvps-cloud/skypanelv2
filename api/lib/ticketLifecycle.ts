/**
 * Support ticket lifecycle — the single source of truth for status transitions
 * and SLA bookkeeping, shared by the customer route (`api/routes/support.ts`)
 * and the admin route (`api/routes/admin/tickets.ts`).
 *
 * Before this module the two routes disagreed: the admin route validated
 * transitions and stamped `resolved_at` (only for the 'resolved' status), while
 * the customer route validated nothing and stamped nothing. The result was
 * completed tickets that still carried a live `due_by` and a NULL `resolved_at`,
 * so the SLA clock never stopped. Every status write now goes through
 * `buildStatusTransitionSql` so the rules hold no matter which surface fires.
 */

export type SupportTicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type SupportTicketPriority = "low" | "medium" | "high" | "urgent";

export const SUPPORT_TICKET_STATUSES: readonly SupportTicketStatus[] = [
  "open",
  "in_progress",
  "resolved",
  "closed",
];

export const SUPPORT_TICKET_PRIORITIES: readonly SupportTicketPriority[] = [
  "low",
  "medium",
  "high",
  "urgent",
];

/**
 * Statuses that mean "no longer being worked". A ticket in one of these does not
 * accrue SLA — see `isSlaBreached` / `getSlaState` in
 * `src/components/support/shared/constants.ts` for the display-side mirror.
 */
export const TERMINAL_TICKET_STATUSES: ReadonlySet<SupportTicketStatus> = new Set(
  ["resolved", "closed"],
);

export function isTerminalStatus(status: string | null | undefined): boolean {
  return TERMINAL_TICKET_STATUSES.has(status as SupportTicketStatus);
}

/**
 * Flat priority -> SLA hours table, applied at ticket creation and again
 * whenever priority changes or a terminal ticket is reopened. Not an
 * admin-configurable policy table — adjust these constants directly if the
 * business needs different targets.
 */
export const SLA_HOURS_BY_PRIORITY: Record<string, number> = {
  urgent: 4,
  high: 24,
  medium: 48,
  low: 96,
};

/** ISO timestamp for the SLA target of a ticket at the given priority. */
export function computeTicketDueBy(priority: string): string {
  const hours = SLA_HOURS_BY_PRIORITY[priority] ?? SLA_HOURS_BY_PRIORITY.medium;
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

/**
 * Legal status moves. `closed` and `resolved` are interchangeable in both
 * directions, and both can return to either active status — re-opening a closed
 * ticket straight into `in_progress` is a legitimate support action (previously
 * `resolved` allowed it but `closed` did not, for no stated reason).
 */
export const ALLOWED_TICKET_STATUS_TRANSITIONS: Record<
  SupportTicketStatus,
  SupportTicketStatus[]
> = {
  open: ["in_progress", "resolved", "closed"],
  in_progress: ["open", "resolved", "closed"],
  resolved: ["open", "in_progress", "closed"],
  closed: ["open", "in_progress", "resolved"],
};

/**
 * Validate a requested transition. Re-saving the same status is always a no-op
 * success, not an error — only an actual change is checked against the table.
 */
export function isAllowedTransition(
  currentStatus: SupportTicketStatus,
  nextStatus: SupportTicketStatus,
): boolean {
  if (currentStatus === nextStatus) return true;
  return (ALLOWED_TICKET_STATUS_TRANSITIONS[currentStatus] || []).includes(
    nextStatus,
  );
}

/** Human-readable list for the 400 response body when a transition is rejected. */
export function allowedTransitionsFrom(
  currentStatus: SupportTicketStatus,
): SupportTicketStatus[] {
  return ALLOWED_TICKET_STATUS_TRANSITIONS[currentStatus] || [];
}

/**
 * A priority change moves the SLA target, but only while the ticket is still
 * being worked — re-targeting a resolved/closed ticket would restart a clock
 * that is supposed to be stopped.
 */
export function shouldRecomputeDueBy(
  oldPriority: string | null | undefined,
  newPriority: string | null | undefined,
  status: string | null | undefined,
): boolean {
  if (!newPriority || newPriority === oldPriority) return false;
  return !isTerminalStatus(status);
}

export interface StatusTransitionSql {
  /** Comma-separated assignments, ready to drop after `SET`. */
  setSql: string;
  /** Values for the placeholders allocated inside `setSql`, in order. */
  params: unknown[];
  /** Next free placeholder index for the caller's WHERE clause. */
  nextPlaceholder: number;
}

/**
 * Build the `SET` clause for a status write, including all completion/reopen
 * bookkeeping.
 *
 *   -> resolved  : stamp resolved_at (first time only), clear closed_at
 *   -> closed    : stamp closed_at (first time only), keep resolved_at
 *   -> open/in_progress *from a terminal status* : clear resolved_at/closed_at,
 *                  stamp reopened_at, bump reopen_count, and issue a **fresh**
 *                  due_by from the ticket's current priority so the reopened
 *                  ticket gets a realistic target instead of an already-expired one
 *
 * Placeholders are allocated from `placeholderStart` upward. Each placeholder is
 * used exactly once and only ever in a column assignment — never also in a text
 * comparison. That matters: the previous inline implementation reused `$1` for
 * both `status = $1` (varchar) and a `CASE WHEN $1 = 'resolved'` (text)
 * comparison, which makes Postgres raise 42P08 "inconsistent types deduced for
 * parameter $1", because parameter-type resolution happens before coercion and
 * a cast on one usage does not resolve it.
 */
export function buildStatusTransitionSql(opts: {
  nextStatus: SupportTicketStatus;
  currentStatus: SupportTicketStatus;
  /** The ticket's current priority — drives the recomputed due_by on reopen. */
  priority?: string | null;
  placeholderStart?: number;
}): StatusTransitionSql {
  const { nextStatus, currentStatus, priority } = opts;
  let p = opts.placeholderStart ?? 1;

  const assignments: string[] = [];
  const params: unknown[] = [];

  assignments.push(`status = $${p++}`);
  params.push(nextStatus);
  assignments.push(`updated_at = NOW()`);

  if (nextStatus === "resolved") {
    assignments.push(`resolved_at = COALESCE(resolved_at, NOW())`);
    // No longer closed, if it ever was.
    assignments.push(`closed_at = NULL`);
  } else if (nextStatus === "closed") {
    // Preserve resolved_at: a ticket resolved and then closed keeps the moment
    // it was actually resolved.
    assignments.push(`closed_at = COALESCE(closed_at, NOW())`);
  } else if (isTerminalStatus(currentStatus)) {
    // Terminal -> active: a genuine reopen.
    assignments.push(`resolved_at = NULL`);
    assignments.push(`closed_at = NULL`);
    assignments.push(`reopened_at = NOW()`);
    assignments.push(`reopen_count = reopen_count + 1`);
    assignments.push(`due_by = $${p++}::timestamptz`);
    params.push(computeTicketDueBy(priority || "medium"));
  }

  return {
    setSql: assignments.join(", "),
    params,
    nextPlaceholder: p,
  };
}
