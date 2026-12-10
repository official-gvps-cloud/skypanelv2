import {
  CheckCircle,
  Clock,
  Mail,
  MailOpen,
} from "lucide-react";
import type { BadgeProps } from "@/components/reui/badge";
import { TicketPriority, TicketStatus } from "@/types/support";

/**
 * Returns a stable day key (YYYY-MM-DD) for a date-like value, ignoring time.
 * Used by the ticket thread to decide when to render a day divider.
 */
export function dayKey(date: string | Date): string {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

/**
 * Human-readable day label. Shows "Today" / "Yesterday" when appropriate,
 * otherwise the locale-formatted weekday + month + day.
 */
export function dayLabel(date: string | Date): string {
  const target = new Date(date);
  const now = new Date();
  const todayKey = dayKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  if (dayKey(target) === todayKey) return "Today";
  if (dayKey(target) === dayKey(yesterday)) return "Yesterday";

  return target.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: target.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export const TICKET_STATUS_META: Record<
  TicketStatus,
  { label: string; className: string; icon: React.ElementType }
> = {
  open: {
    label: "Open",
    className:
      "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    icon: Mail,
  },
  in_progress: {
    label: "In Progress",
    className:
      "border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400",
    icon: Clock,
  },
  resolved: {
    label: "Resolved",
    className:
      "border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    icon: CheckCircle,
  },
  closed: {
    label: "Closed",
    className: "border-muted-foreground/15 bg-muted text-muted-foreground",
    icon: MailOpen,
  },
};

export const TICKET_PRIORITY_META: Record<
  TicketPriority,
  { label: string; className: string }
> = {
  low: {
    label: "Low",
    className: "border-muted-foreground/15 bg-muted text-muted-foreground",
  },
  medium: {
    label: "Medium",
    className:
      "border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400",
  },
  high: {
    label: "High",
    className:
      "border-orange-500/20 bg-orange-500/10 text-orange-600 dark:text-orange-400",
  },
  urgent: {
    label: "Urgent",
    className: "border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400",
  },
};

// ---------------------------------------------------------------------------
// ReUI badge variant mappers
// ---------------------------------------------------------------------------
// Maps ticket domain enums to the ReUI `Badge` variant set (see
// `@/components/reui/badge`). Use these instead of hand-rolled Tailwind classes
// so status/priority pills stay consistent with the design system.

export const TICKET_STATUS_BADGE_VARIANT: Record<
  TicketStatus,
  BadgeProps["variant"]
> = {
  open: "warning-light",
  in_progress: "info-light",
  resolved: "success-light",
  closed: "secondary",
};

export const TICKET_PRIORITY_BADGE_VARIANT: Record<
  TicketPriority,
  BadgeProps["variant"]
> = {
  low: "secondary",
  medium: "info-light",
  high: "warning-light",
  urgent: "destructive-light",
};

// ---------------------------------------------------------------------------
// Status grouping
// ---------------------------------------------------------------------------
// Shared vocabulary for every status dropdown, admin and customer alike. The
// `active` meta-status resolves to the same set as the backend's `status=active`
// filter (see ACTIVE_TICKET_STATUSES in api/lib/ticketFilters.ts), so a list
// filtered client-side and one filtered server-side always agree.

export type TicketStatusFilter = "all" | "active" | TicketStatus;

/** Statuses that still need attention — the working queue. */
export const ACTIVE_TICKET_STATUSES: readonly TicketStatus[] = [
  "open",
  "in_progress",
];

/** Statuses that are done. Mirrors TERMINAL_TICKET_STATUSES on the backend. */
export const TERMINAL_TICKET_STATUSES: ReadonlySet<TicketStatus> = new Set([
  "resolved",
  "closed",
]);

export function isTerminalTicketStatus(
  status: TicketStatus | undefined | null,
): boolean {
  return !!status && TERMINAL_TICKET_STATUSES.has(status);
}

/** Options for a status filter dropdown, in display order. */
export const TICKET_STATUS_FILTER_OPTIONS: ReadonlyArray<{
  value: TicketStatusFilter;
  label: string;
}> = [
  { value: "active", label: "Active" },
  { value: "all", label: "All tickets" },
  ...(Object.keys(TICKET_STATUS_META) as TicketStatus[]).map((status) => ({
    value: status as TicketStatusFilter,
    label: TICKET_STATUS_META[status].label,
  })),
];

/** Does a ticket status satisfy the given filter selection? */
export function matchesStatusFilter(
  status: TicketStatus,
  filter: TicketStatusFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "active") return ACTIVE_TICKET_STATUSES.includes(status);
  return status === filter;
}

// ---------------------------------------------------------------------------
// SLA helpers
// ---------------------------------------------------------------------------
// SLA targets are an INTERNAL commitment, so `getSlaState` returns "none" for
// any non-admin caller. Use it everywhere — it is the only SLA implementation.
// Two hand-rolled variants used to exist (one in TicketDetailHeader with no
// terminal-status check at all, one in TicketInfoSidebar keyed off resolved_at
// alone), and both rendered "SLA Overdue" forever on completed tickets.

/** Terminal statuses that no longer count toward SLA breach. */
const SLA_TERMINAL_STATUSES = TERMINAL_TICKET_STATUSES;

/**
 * A ticket is SLA-breaching when it has a `due_by` that is in the past AND the
 * ticket is not yet in a terminal (resolved/closed) state. Returns false when
 * there is no SLA target set (null `due_by`).
 */
export function isSlaBreached(ticket: {
  due_by?: string | null;
  status?: TicketStatus;
}): boolean {
  if (!ticket.due_by) return false;
  if (ticket.status && SLA_TERMINAL_STATUSES.has(ticket.status)) return false;
  return new Date(ticket.due_by).getTime() < Date.now();
}

/**
 * How far (in milliseconds) the SLA due date is from now. Negative = overdue.
 * Returns null when no due date is set.
 */
export function slaDistance(ticket: {
  due_by?: string | null;
}): number | null {
  if (!ticket.due_by) return null;
  return new Date(ticket.due_by).getTime() - Date.now();
}

export type SlaKind = "none" | "due" | "breached" | "met" | "late";

export interface SlaState {
  kind: SlaKind;
  /** Empty when kind is "none". */
  label: string;
  /** Badge classes; empty when kind is "none". */
  className: string;
}

const SLA_NONE: SlaState = { kind: "none", label: "", className: "" };

/** "3h" / "2d" / "45m" — coarse, human-readable duration. */
function formatSlaDistance(ms: number): string {
  const abs = Math.abs(ms);
  const minutes = Math.round(abs / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.round(abs / 3_600_000);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(abs / 86_400_000)}d`;
}

export interface SlaTicketFields {
  due_by?: string | null;
  status?: TicketStatus;
  resolved_at?: string | null;
  closed_at?: string | null;
}

/**
 * The single SLA presentation helper.
 *
 *   none     — no target, or the viewer is not staff (SLA is admin-only)
 *   due      — still running, not yet past the target
 *   breached — running and past the target
 *   met      — completed on or before the target
 *   late     — completed after the target
 *
 * A completed ticket NEVER reports "breached": once it is resolved or closed the
 * clock has stopped, and the outcome is judged against when it actually
 * completed (`resolved_at` / `closed_at`).
 */
export function getSlaState(
  ticket: SlaTicketFields,
  options: { isAdmin?: boolean } = {},
): SlaState {
  if (!options.isAdmin) return SLA_NONE;
  if (!ticket.due_by) return SLA_NONE;

  const dueMs = new Date(ticket.due_by).getTime();
  if (!Number.isFinite(dueMs)) return SLA_NONE;

  if (isTerminalTicketStatus(ticket.status)) {
    const completedRaw = ticket.resolved_at || ticket.closed_at;
    const completedMs = completedRaw ? new Date(completedRaw).getTime() : NaN;
    if (!Number.isFinite(completedMs)) {
      // Completed before this bookkeeping existed — say so rather than guess.
      return {
        kind: "met",
        label: "SLA closed",
        className: "border-muted-foreground/15 bg-muted text-muted-foreground",
      };
    }
    if (completedMs > dueMs) {
      return {
        kind: "late",
        label: `Closed ${formatSlaDistance(completedMs - dueMs)} late`,
        className:
          "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      };
    }
    return {
      kind: "met",
      label: "SLA met",
      className:
        "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    };
  }

  const remaining = dueMs - Date.now();
  if (remaining < 0) {
    return {
      kind: "breached",
      label: `SLA overdue by ${formatSlaDistance(remaining)}`,
      className: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
    };
  }
  return {
    kind: "due",
    label: `SLA due in ${formatSlaDistance(remaining)}`,
    className:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  };
}

// ---------------------------------------------------------------------------
// Reopen-request detection
// ---------------------------------------------------------------------------

/**
 * True when a message is a customer reopen request. Backend stores these as
 * replies prefixed with the sentinel below; the user-side reopen endpoint
 * inserts them. Used by the inbox to flag/queue reopen requests.
 */
export const REOPEN_REQUEST_PREFIX = "[REOPEN_REQUEST]";

export function isReopenRequestMessageBody(message: string): boolean {
  return typeof message === "string" && message.startsWith(REOPEN_REQUEST_PREFIX);
}

// ---------------------------------------------------------------------------
// Client-side attachment upload guards
// ---------------------------------------------------------------------------
// These are UX-only guards (the server is the source of truth). They stop users
// from queueing obviously-oversized/too-many files that would just fail (or
// freeze the tab) at the network layer. Keep them in sync with the backend
// MAX_FILE_SIZE / TICKET_MAX_ATTACHMENTS_PER_TICKET defaults (10 MiB / 25).
//
// Allowed types (PNG / JPEG / GIF / plain text only — see
// api/lib/ticketAttachmentConfig.ts). Mirrored here as the file-input `accept`.

/** Aggregate size cap across all queued attachments (10 MiB, matching the backend MAX_FILE_SIZE default). */
export const TICKET_ATTACHMENT_MAX_TOTAL_BYTES = 10 * 1024 * 1024;
/** Per-file size cap (same as the aggregate — one file can fill the budget). */
export const TICKET_ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Max number of files queued for a single reply/create. */
export const TICKET_ATTACHMENT_MAX_COUNT = 10;
/** Accept attribute for ticket attachment file inputs (mirrors the server allowlist). */
export const TICKET_ATTACHMENT_ACCEPT = ".png,.jpg,.jpeg,.gif,.txt";

export interface AttachmentGuardResult {
  accepted: File[];
  rejected: { file: File; reason: string }[];
}

/**
 * Filter a batch of newly-selected files against the size/count guards, given
 * the files already queued. Returns accepted + a per-file rejection list so the
 * caller can surface a toast naming the offending files.
 */
export function filterAttachmentBatch(
  incoming: File[],
  alreadyQueued: File[],
): AttachmentGuardResult {
  const accepted: File[] = [];
  const rejected: AttachmentGuardResult["rejected"] = [];
  let totalBytes = alreadyQueued.reduce((sum, f) => sum + f.size, 0);
  let count = alreadyQueued.length;

  for (const file of incoming) {
    if (count >= TICKET_ATTACHMENT_MAX_COUNT) {
      rejected.push({ file, reason: `max ${TICKET_ATTACHMENT_MAX_COUNT} files` });
      continue;
    }
    if (file.size > TICKET_ATTACHMENT_MAX_FILE_BYTES) {
      rejected.push({ file, reason: `exceeds 10MB` });
      continue;
    }
    if (totalBytes + file.size > TICKET_ATTACHMENT_MAX_TOTAL_BYTES) {
      rejected.push({ file, reason: `would exceed 10MB total` });
      continue;
    }
    accepted.push(file);
    totalBytes += file.size;
    count += 1;
  }

  return { accepted, rejected };
}
