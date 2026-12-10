/**
 * Typed API client wrappers for the support-tickets domain.
 *
 * Covers both the admin surface (`/admin/tickets/*`) and the customer surface
 * (`/support/tickets/*`). Each method returns a discriminated result object
 * (`{ success, data?, error? }`) so callers (TanStack Query hooks) can throw
 * on failure to trigger React Query's error path.
 *
 * Auth is cookie-based via `apiClient` (HttpOnly `skypanel_auth_token`). No
 * tokens are passed explicitly. The SSE streams are NOT covered here — they
 * use a raw `EventSource` and live in the view components.
 */

import { apiClient } from "@/lib/api";
import { normalizeAdminListTicket } from "@/lib/supportAdminTickets";
import type {
  SupportTicket,
  TicketCategory,
  TicketDepartment,
  TicketListMetrics,
  TicketMessage,
  TicketPriority,
  TicketStatus,
} from "@/types/support";

// ---------------------------------------------------------------------------
// Request / response shapes
// ---------------------------------------------------------------------------

export interface TicketListFilters {
  page?: number;
  limit?: number;
  status?: TicketStatus | "all" | "active";
  priority?: TicketPriority | "all";
  category?: string;
  /** "unassigned" | "me" | a user UUID */
  assigned_to?: string;
  escalated?: boolean;
  /** false (default, excludes archived) | true (archived only) | "all" */
  archived?: boolean | "all";
  search?: string;
  sort?: TicketSort;
  department_id?: string;
}

export type TicketSort =
  | "created_at_desc"
  | "created_at_asc"
  | "updated_at_desc"
  | "priority_desc"
  | "due_by_asc";

export interface TicketListResponse {
  tickets: SupportTicket[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  metrics?: TicketListMetrics;
}

export interface AssignableMember {
  userId: string;
  userName: string | null;
  userEmail: string | null;
}

export interface TicketMacro {
  id: string;
  title: string;
  body: string;
  category?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface TicketAttachment {
  id: string;
  ticket_id: string;
  reply_id?: string | null;
  uploaded_by?: string | null;
  uploaded_by_name?: string | null;
  email?: string | null;
  file_name: string;
  storage_key?: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  created_at: string;
}

export interface SendReplyInput {
  message: string;
  is_internal?: boolean;
}

export interface SendReplyResponse {
  reply: TicketMessage;
}

export interface UpdatePriorityCategoryInput {
  priority?: TicketPriority;
  category?: TicketCategory | string;
  department_id?: string | null;
}

export interface CreateTicketInput {
  subject: string;
  message: string;
  priority: TicketPriority;
  category: string;
  vpsId?: string;
  /** Enhance hosting subscription to attach; validated against the caller's org. */
  hostingSubscriptionId?: string;
  /** App Platform server to attach; mutually exclusive with VPS/hosting. */
  platformServerId?: string;
  departmentId?: string;
  /** Admins may create on behalf of an org. */
  organizationId?: string;
}

export interface BulkStatusInput {
  ticketIds: string[];
  status: TicketStatus;
}

export interface BulkAssignInput {
  ticketIds: string[];
  /** UUID or null to unassign. */
  assigned_to?: string | null;
}

export interface BulkResult {
  updated: Array<{ id: string; subject?: string }>;
  skipped: Array<{ id: string; reason?: string }>;
}

export interface SaveMacroInput {
  title: string;
  body: string;
  category?: string;
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

/**
 * Result shape matches `src/services/notesService.ts` — `success` is a boolean
 * and both `data` and `error` are optional. This avoids discriminated-union
 * narrowing pitfalls and lets callers do `if (!result.success) { result.error }`.
 */
export type ServiceResult<T> = { success: boolean; data?: T; error?: string };

function ok<T>(data: T): ServiceResult<T> {
  return { success: true, data };
}
function fail(error: string): ServiceResult<never> {
  return { success: false, error };
}

function msgFromError(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message || fallback;
  if (typeof error === "string") return error;
  return fallback;
}

// ---------------------------------------------------------------------------
// Query-string builder for the list endpoint
// ---------------------------------------------------------------------------

function toListParams(filters: TicketListFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.page != null) params.page = String(filters.page);
  if (filters.limit != null) params.limit = String(filters.limit);
  if (filters.status && filters.status !== "all") params.status = filters.status;
  if (filters.priority && filters.priority !== "all") params.priority = filters.priority;
  if (filters.category) params.category = filters.category;
  if (filters.assigned_to) params.assigned_to = filters.assigned_to;
  if (typeof filters.escalated === "boolean") params.escalated = String(filters.escalated);
  if (filters.archived === "all") params.archived = "all";
  else if (typeof filters.archived === "boolean") params.archived = String(filters.archived);
  if (filters.search && filters.search.trim()) params.search = filters.search.trim();
  if (filters.sort) params.sort = filters.sort;
  if (filters.department_id) params.department_id = filters.department_id;
  return params;
}

function buildQueryString(params: Record<string, string>): string {
  const sp = new URLSearchParams(params);
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

class SupportTicketsService {
  // --- Lists -------------------------------------------------------------

  /** Admin: paginated, filterable ticket list. */
  async listAdminTickets(
    filters: TicketListFilters,
  ): Promise<ServiceResult<TicketListResponse>> {
    try {
      const res = await apiClient.get<TicketListResponse>(
        `/admin/tickets${buildQueryString(toListParams(filters))}`,
      );
      return ok(res);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load tickets"));
    }
  }

  /**
   * Customer: paginated, filterable ticket list. Uses the same query-param
   * vocabulary as `listAdminTickets` (including the `active` meta-status) so the
   * two surfaces agree on what each status filter means; the server ignores the
   * staff-only assigned_to/escalated/archived params for this route.
   */
  async listUserTickets(
    filters: TicketListFilters = {},
  ): Promise<ServiceResult<TicketListResponse>> {
    try {
      const res = await apiClient.get<TicketListResponse>(
        `/support/tickets${buildQueryString(toListParams(filters))}`,
      );
      return ok({
        tickets: res.tickets || [],
        pagination: res.pagination || {
          page: 1,
          limit: res.tickets?.length || 0,
          total: res.tickets?.length || 0,
          totalPages: 1,
        },
      });
    } catch (error) {
      return fail(msgFromError(error, "Failed to load tickets"));
    }
  }

  /**
   * Customer: a single ticket by id. The full-page detail view uses this rather
   * than searching the list, which no longer contains every ticket now that the
   * list is filtered and paginated.
   */
  async getUserTicket(ticketId: string): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.get<{ ticket: SupportTicket }>(
        `/support/tickets/${ticketId}`,
      );
      return ok(res.ticket);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load ticket"));
    }
  }

  /**
   * Admin: a single ticket by id (same joins as the list — VPS + hosting
   * context). Used when the ticket is not in the current inbox filter cache
   * (closed/archived deep links).
   */
  async getAdminTicket(ticketId: string): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.get<{ ticket: SupportTicket }>(
        `/admin/tickets/${ticketId}`,
      );
      return ok(normalizeAdminListTicket(res.ticket));
    } catch (error) {
      return fail(msgFromError(error, "Failed to load ticket"));
    }
  }

  // --- Replies -----------------------------------------------------------

  /** Admin sees internal notes; customer route strips them. */
  async listReplies(
    ticketId: string,
    isAdmin: boolean,
  ): Promise<ServiceResult<TicketMessage[]>> {
    try {
      const base = isAdmin ? "/admin/tickets" : "/support/tickets";
      const res = await apiClient.get<{ replies: TicketMessage[] }>(
        `${base}/${ticketId}/replies`,
      );
      return ok(res.replies || []);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load conversation"));
    }
  }

  async sendReply(
    ticketId: string,
    input: SendReplyInput,
    isAdmin: boolean,
  ): Promise<ServiceResult<TicketMessage>> {
    try {
      const path = isAdmin
        ? `/admin/tickets/${ticketId}/replies`
        : `/support/tickets/${ticketId}/replies`;
      const res = await apiClient.post<SendReplyResponse>(path, input);
      return ok(res.reply);
    } catch (error) {
      return fail(msgFromError(error, "Failed to send reply"));
    }
  }

  // --- Status / priority / category -------------------------------------

  async updateStatus(
    ticketId: string,
    status: TicketStatus,
  ): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.patch<{ ticket: SupportTicket }>(
        `/admin/tickets/${ticketId}/status`,
        { status },
      );
      return ok(res.ticket);
    } catch (error) {
      return fail(msgFromError(error, "Failed to update status"));
    }
  }

  async updatePriorityCategory(
    ticketId: string,
    input: UpdatePriorityCategoryInput,
  ): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.patch<{ ticket: SupportTicket }>(
        `/admin/tickets/${ticketId}`,
        input,
      );
      return ok(res.ticket);
    } catch (error) {
      return fail(msgFromError(error, "Failed to update ticket"));
    }
  }

  // --- Escalation / archive / assignment --------------------------------

  async toggleEscalation(
    ticketId: string,
    escalated: boolean,
  ): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.patch<{ ticket: SupportTicket }>(
        `/admin/tickets/${ticketId}/escalate`,
        { escalated },
      );
      return ok(res.ticket);
    } catch (error) {
      return fail(msgFromError(error, "Failed to toggle escalation"));
    }
  }

  async toggleArchive(
    ticketId: string,
    archived: boolean,
  ): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.patch<{ ticket: SupportTicket }>(
        `/admin/tickets/${ticketId}/archive`,
        { archived },
      );
      return ok(res.ticket);
    } catch (error) {
      return fail(msgFromError(error, "Failed to archive ticket"));
    }
  }

  /**
   * Single-ticket assign reuses the bulk-assign endpoint because it accepts
   * `null` (unassign), unlike the user-side PUT which requires a UUID.
   * Returns no data — callers invalidate the per-ticket detail key so the
   * assignee badge refetches from the canonical source.
   */
  async assignTicket(
    ticketId: string,
    assignedTo: string | null,
  ): Promise<ServiceResult<void>> {
    try {
      await apiClient.post(`/admin/tickets/bulk-assign`, {
        ticketIds: [ticketId],
        assigned_to: assignedTo,
      });
      return ok(undefined);
    } catch (error) {
      return fail(msgFromError(error, "Failed to assign ticket"));
    }
  }

  async deleteTicket(ticketId: string): Promise<ServiceResult<true>> {
    try {
      await apiClient.delete(`/admin/tickets/${ticketId}`);
      return ok(true);
    } catch (error) {
      return fail(msgFromError(error, "Failed to delete ticket"));
    }
  }

  // --- Bulk ---------------------------------------------------------------

  async bulkStatus(input: BulkStatusInput): Promise<ServiceResult<BulkResult>> {
    try {
      const res = await apiClient.post<BulkResult>(
        `/admin/tickets/bulk-status`,
        input,
      );
      return ok(res);
    } catch (error) {
      return fail(msgFromError(error, "Bulk status update failed"));
    }
  }

  async bulkAssign(input: BulkAssignInput): Promise<ServiceResult<BulkResult>> {
    try {
      const res = await apiClient.post<BulkResult>(
        `/admin/tickets/bulk-assign`,
        input,
      );
      return ok(res);
    } catch (error) {
      return fail(msgFromError(error, "Bulk assignment failed"));
    }
  }

  /**
   * No dedicated bulk-archive endpoint — fans out to N PATCH calls.
   * Partial failures are reported in the summary, with a per-failure reason so
   * the admin can distinguish a 403 (permission) from a 404 (already gone).
   * A 401 (session expired) is re-thrown so apiClient's auto-logout wins the
   * race instead of being swallowed into a per-id failure.
   */
  async bulkArchive(
    ticketIds: string[],
    archived: boolean,
  ): Promise<
    ServiceResult<{ ok: string[]; failed: Array<{ id: string; reason: string }> }>
  > {
    const okIds: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];
    await Promise.all(
      ticketIds.map(async (id) => {
        try {
          await apiClient.patch(`/admin/tickets/${id}/archive`, { archived });
          okIds.push(id);
        } catch (e: any) {
          // Let a 401 propagate so the global auto-logout fires once.
          if (e?.status === 401) throw e;
          failed.push({ id, reason: msgFromError(e, "Archive failed") });
        }
      }),
    );
    return ok({ ok: okIds, failed });
  }

  // --- Assignable members / macros / attachments ------------------------

  async listAssignableMembers(
    ticketId: string,
  ): Promise<ServiceResult<AssignableMember[]>> {
    try {
      const res = await apiClient.get<{ members: AssignableMember[] }>(
        `/admin/tickets/${ticketId}/assignable-members`,
      );
      return ok(res.members || []);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load assignable members"));
    }
  }

  async listMacros(): Promise<ServiceResult<TicketMacro[]>> {
    try {
      const res = await apiClient.get<{ macros: TicketMacro[] }>(
        `/admin/tickets/macros`,
      );
      return ok(res.macros || []);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load macros"));
    }
  }

  async saveMacro(
    input: SaveMacroInput & { id?: string | null },
  ): Promise<ServiceResult<TicketMacro>> {
    try {
      const res = input.id
        ? await apiClient.put<{ macro: TicketMacro }>(
            `/admin/tickets/macros/${input.id}`,
            input,
          )
        : await apiClient.post<{ macro: TicketMacro }>(
            `/admin/tickets/macros`,
            input,
          );
      return ok(res.macro);
    } catch (error) {
      return fail(msgFromError(error, "Failed to save macro"));
    }
  }

  async deleteMacro(macroId: string): Promise<ServiceResult<true>> {
    try {
      await apiClient.delete(`/admin/tickets/macros/${macroId}`);
      return ok(true);
    } catch (error) {
      return fail(msgFromError(error, "Failed to delete macro"));
    }
  }

  async listDepartments(
    isAdmin = false,
  ): Promise<ServiceResult<TicketDepartment[]>> {
    try {
      const path = isAdmin ? "/admin/tickets/departments" : "/support/departments";
      const res = await apiClient.get<{ departments: TicketDepartment[] }>(path);
      return ok(res.departments || []);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load departments"));
    }
  }

  async saveDepartment(input: {
    id?: string | null;
    name: string;
    description?: string | null;
    is_active?: boolean;
    display_order?: number;
  }): Promise<ServiceResult<TicketDepartment>> {
    try {
      if (input.id) {
        const res = await apiClient.put<{ department: TicketDepartment }>(
          `/admin/tickets/departments/${input.id}`,
          {
            name: input.name,
            description: input.description,
            is_active: input.is_active,
            display_order: input.display_order,
          },
        );
        return ok(res.department);
      }
      const res = await apiClient.post<{ department: TicketDepartment }>(
        `/admin/tickets/departments`,
        {
          name: input.name,
          description: input.description,
          is_active: input.is_active,
          display_order: input.display_order,
        },
      );
      return ok(res.department);
    } catch (error) {
      return fail(msgFromError(error, "Failed to save department"));
    }
  }

  async deleteDepartment(departmentId: string): Promise<ServiceResult<true>> {
    try {
      await apiClient.delete(`/admin/tickets/departments/${departmentId}`);
      return ok(true);
    } catch (error) {
      return fail(msgFromError(error, "Failed to delete department"));
    }
  }

  async markReplyPrivate(
    ticketId: string,
    replyId: string,
  ): Promise<ServiceResult<TicketMessage>> {
    try {
      const res = await apiClient.patch<{ reply: TicketMessage }>(
        `/admin/tickets/${ticketId}/replies/${replyId}`,
        { is_internal: true },
      );
      return ok(res.reply);
    } catch (error) {
      return fail(msgFromError(error, "Failed to mark message private"));
    }
  }

  async submitSatisfaction(
    ticketId: string,
    score: number,
    comment?: string,
  ): Promise<ServiceResult<{ csat_score: number; csat_submitted_at: string }>> {
    try {
      const res = await apiClient.post<{
        csat: { csat_score: number; csat_submitted_at: string };
      }>(`/support/tickets/${ticketId}/satisfaction`, { score, comment });
      return ok(res.csat);
    } catch (error) {
      return fail(msgFromError(error, "Failed to submit satisfaction"));
    }
  }

  async getGuestTicket(token: string): Promise<
    ServiceResult<{ ticket: SupportTicket; replies: TicketMessage[] }>
  > {
    try {
      const res = await apiClient.get<{
        ticket: SupportTicket;
        replies: TicketMessage[];
      }>(`/support/guest/${token}`);
      return ok({
        ticket: res.ticket,
        replies: res.replies || [],
      });
    } catch (error) {
      return fail(msgFromError(error, "Failed to load ticket"));
    }
  }

  async replyGuestTicket(
    token: string,
    message: string,
  ): Promise<ServiceResult<TicketMessage>> {
    try {
      const res = await apiClient.post<{ reply: TicketMessage }>(
        `/support/guest/${token}/replies`,
        { message },
      );
      return ok(res.reply);
    } catch (error) {
      return fail(msgFromError(error, "Failed to send reply"));
    }
  }

  async submitGuestSatisfaction(
    token: string,
    score: number,
    comment?: string,
  ): Promise<ServiceResult<{ csat_score: number; csat_submitted_at: string }>> {
    try {
      const res = await apiClient.post<{
        csat: { csat_score: number; csat_submitted_at: string };
      }>(`/support/guest/${token}/satisfaction`, { score, comment });
      return ok(res.csat);
    } catch (error) {
      return fail(msgFromError(error, "Failed to submit satisfaction"));
    }
  }

  async listAttachments(
    ticketId: string,
    isAdmin = false,
  ): Promise<ServiceResult<TicketAttachment[]>> {
    try {
      const base = isAdmin ? "/admin/tickets" : "/support/tickets";
      const res = await apiClient.get<{ attachments: TicketAttachment[] }>(
        `${base}/${ticketId}/attachments`,
      );
      return ok(res.attachments || []);
    } catch (error) {
      return fail(msgFromError(error, "Failed to load attachments"));
    }
  }

  async uploadAttachment(
    ticketId: string,
    file: File,
    replyId?: string,
    isAdmin = false,
  ): Promise<ServiceResult<TicketAttachment>> {
    try {
      const base = isAdmin ? "/admin/tickets" : "/support/tickets";
      const form = new FormData();
      form.append("file", file);
      if (replyId) form.append("reply_id", replyId);
      const res = await apiClient.postFormData<{ attachment: TicketAttachment }>(
        `${base}/${ticketId}/attachments`,
        form,
      );
      return ok(res.attachment);
    } catch (error) {
      return fail(msgFromError(error, "Failed to upload attachment"));
    }
  }

  async deleteAttachment(
    ticketId: string,
    attachmentId: string,
    isAdmin = false,
  ): Promise<ServiceResult<true>> {
    try {
      const base = isAdmin ? "/admin/tickets" : "/support/tickets";
      await apiClient.delete(
        `${base}/${ticketId}/attachments/${attachmentId}`,
      );
      return ok(true);
    } catch (error) {
      return fail(msgFromError(error, "Failed to delete attachment"));
    }
  }

  // --- Customer-side extras ----------------------------------------------

  /**
   * Request reopen of a terminal ticket (status resolved or closed).
   * Surfaces to admins as a [REOPEN_REQUEST]-prefixed reply.
   */
  async requestReopen(
    ticketId: string,
    message?: string,
  ): Promise<ServiceResult<TicketMessage>> {
    try {
      const res = await apiClient.post<{ reply: TicketMessage }>(
        `/support/tickets/${ticketId}/reopen-request`,
        message ? { message } : {},
      );
      return ok(res.reply);
    } catch (error) {
      return fail(msgFromError(error, "Failed to submit reopen request"));
    }
  }

  async createTicket(
    input: CreateTicketInput,
  ): Promise<ServiceResult<SupportTicket>> {
    try {
      const res = await apiClient.post<{ ticket: SupportTicket }>(
        `/support/tickets`,
        input,
      );
      return ok(res.ticket);
    } catch (error) {
      return fail(msgFromError(error, "Failed to create ticket"));
    }
  }

  // --- Creator wallet balance (separate domain) --------------------------

  async getCreatorWalletBalance(
    userId: string,
  ): Promise<ServiceResult<number>> {
    try {
      const res = await apiClient.get<{
        billing?: { wallet_balance?: number };
      }>(`/admin/users/${userId}/detail`);
      return ok(Number(res.billing?.wallet_balance ?? 0));
    } catch (error) {
      return fail(msgFromError(error, "Failed to load wallet balance"));
    }
  }
}

export const supportTicketsService = new SupportTicketsService();
