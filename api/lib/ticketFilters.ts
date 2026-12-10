/**
 * Shared WHERE/ORDER/pagination builder for support ticket lists.
 *
 * Extracted from the admin list route so the customer list
 * (`GET /api/support/tickets`) filters and sorts by exactly the same rules —
 * previously the customer endpoint had no filtering at all and each customer
 * view re-implemented its own client-side subset, which is why the two surfaces
 * disagreed about what "open" meant.
 *
 * Callers own their own scoping (organization_id, created_by) and append it to
 * `clauses` before calling, since that is a multi-tenancy boundary and must not
 * be delegated to a generic helper.
 *
 * Assumes the caller's FROM clause uses the aliases `st` (support_tickets),
 * `u` (creator) and `org` (organization), matching both list queries.
 */

import {
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  type SupportTicketStatus,
} from "./ticketLifecycle.js";

/**
 * Meta-status for the working queue: everything that still needs attention.
 * Shared with the frontend's `TICKET_STATUS_GROUPS` so the admin inbox and the
 * customer views resolve "Active" to the same set of rows.
 */
export const ACTIVE_TICKET_STATUSES: readonly SupportTicketStatus[] = [
  "open",
  "in_progress",
];

const CUSTOMER_SORT_MAP: Record<string, string> = {
  created_at_desc: "st.created_at DESC",
  created_at_asc: "st.created_at ASC",
  updated_at_desc: "st.updated_at DESC NULLS LAST",
  priority_desc:
    "CASE st.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC",
};

/** Admins additionally sort by SLA target; `due_by` is not customer-facing. */
const ADMIN_SORT_MAP: Record<string, string> = {
  ...CUSTOMER_SORT_MAP,
  due_by_asc: "st.due_by ASC NULLS LAST",
};

export interface TicketFilterInput {
  status?: string;
  priority?: string;
  category?: string;
  search?: string;
  sort?: string;
  /** Admin only: "unassigned" | "me" | a user UUID. */
  assigned_to?: string;
  /** Admin only: "true" | "false". */
  escalated?: string;
  /** Admin only: "true" (archived only) | "all" | anything else (exclude archived). */
  archived?: string;
  /** UUID of a support_ticket_departments row, or "unassigned". */
  department_id?: string;
}

export interface TicketFilterOptions {
  /** Resolves `assigned_to=me`. Required when admin filters are enabled. */
  currentUserId?: string;
  /**
   * Enables assigned_to / escalated / archived and the `due_by_asc` sort.
   * The customer surface passes false: those are staff concepts, and archiving
   * is an admin-side "remove from view" that customers must not be able to probe.
   */
  includeAdminFilters?: boolean;
}

export interface TicketFilterResult {
  /** Clauses joined with AND, ready to drop after `WHERE`. */
  where: string;
  params: unknown[];
  /** Ready to drop after `ORDER BY`. */
  orderBy: string;
  /** Next free placeholder index (for LIMIT/OFFSET). */
  nextPlaceholder: number;
}

/**
 * Append ticket list filters onto caller-supplied clauses/params.
 *
 * `clauses` should already contain the caller's scoping predicates; pass an
 * empty array for an unscoped (admin) list. Placeholder numbering continues from
 * `params.length + 1`, so scoping params must already be pushed.
 */
export function buildTicketListQuery(
  input: TicketFilterInput,
  clauses: string[],
  params: unknown[],
  options: TicketFilterOptions = {},
): TicketFilterResult {
  const { currentUserId, includeAdminFilters = false } = options;
  let idx = params.length + 1;

  const { status, priority, category, search, sort } = input;

  if (status === "active") {
    // Meta-status: the triage queue. Hides resolved/closed so the list surfaces
    // work that still needs attention.
    clauses.push(
      `st.status IN (${ACTIVE_TICKET_STATUSES.map((s) => `'${s}'`).join(",")})`,
    );
  } else if (status && SUPPORT_TICKET_STATUSES.includes(status as SupportTicketStatus)) {
    clauses.push(`st.status = $${idx++}`);
    params.push(status);
  }

  if (priority && SUPPORT_TICKET_PRIORITIES.includes(priority as any)) {
    clauses.push(`st.priority = $${idx++}`);
    params.push(priority);
  }

  if (category) {
    clauses.push(`st.category = $${idx++}`);
    params.push(category);
  }

  if (includeAdminFilters) {
    const { assigned_to, escalated, archived, department_id } = input;

    if (assigned_to === "unassigned") {
      clauses.push(`st.assigned_to IS NULL`);
    } else if (assigned_to === "me") {
      clauses.push(`st.assigned_to = $${idx++}`);
      params.push(currentUserId);
    } else if (assigned_to) {
      clauses.push(`st.assigned_to = $${idx++}`);
      params.push(assigned_to);
    }

    if (department_id === "unassigned") {
      clauses.push(`st.department_id IS NULL`);
    } else if (department_id) {
      clauses.push(`st.department_id = $${idx++}`);
      params.push(department_id);
    }

    if (escalated === "true") {
      clauses.push(`st.escalated = TRUE`);
    } else if (escalated === "false") {
      clauses.push(`st.escalated = FALSE`);
    }

    if (archived === "true") {
      clauses.push(`st.archived_at IS NOT NULL`);
    } else if (archived !== "all") {
      // Default: exclude archived tickets from the list.
      clauses.push(`st.archived_at IS NULL`);
    }
  } else {
    // Archived is an admin-side soft delete; never surface those to customers,
    // and never let a query param opt back in.
    clauses.push(`st.archived_at IS NULL`);
  }

  if (search && search.trim()) {
    clauses.push(
      `(st.subject ILIKE $${idx} OR st.message ILIKE $${idx} OR u.name ILIKE $${idx} OR u.email ILIKE $${idx} OR org.name ILIKE $${idx})`,
    );
    params.push(`%${search.trim()}%`);
    idx++;
  }

  const sortMap = includeAdminFilters ? ADMIN_SORT_MAP : CUSTOMER_SORT_MAP;

  return {
    where: clauses.length > 0 ? clauses.join(" AND ") : "1=1",
    params,
    orderBy: sortMap[sort || ""] || sortMap.created_at_desc,
    nextPlaceholder: idx,
  };
}

export interface TicketPagination {
  page: number;
  limit: number;
  offset: number;
}

/** Clamp page/limit from raw query strings (limit capped at 100). */
export function parseTicketPagination(
  page: string | undefined,
  limit: string | undefined,
  defaultLimit = 20,
): TicketPagination {
  const pageNum = Math.max(1, parseInt(page || "1", 10) || 1);
  const limitNum = Math.min(
    100,
    Math.max(1, parseInt(limit || String(defaultLimit), 10) || defaultLimit),
  );
  return { page: pageNum, limit: limitNum, offset: (pageNum - 1) * limitNum };
}
