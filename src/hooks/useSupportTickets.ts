/**
 * TanStack Query hooks for the support-tickets domain.
 *
 * Convention follows `src/hooks/useNotes.ts`: a query-key factory, thin
 * `useQuery` wrappers over the service module, and `useMutation` hooks that
 * invalidate the relevant keys on success. Toast UX is handled by callers
 * (via `toast.promise` / `toast.successDescribed`) so hooks stay focused on
 * data + cache invalidation.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  supportTicketsService,
  type AssignableMember,
  type BulkAssignInput,
  type BulkResult,
  type BulkStatusInput,
  type CreateTicketInput,
  type SaveMacroInput,
  type SendReplyInput,
  type TicketAttachment,
  type TicketListFilters,
  type TicketListResponse,
  type TicketMacro,
  type TicketSort,
  type UpdatePriorityCategoryInput,
} from "@/services/supportTicketsService";
import type {
  SupportTicket,
  TicketDepartment,
  TicketMessage,
  TicketStatus,
} from "@/types/support";

// ---------------------------------------------------------------------------
// Query key factory
// ---------------------------------------------------------------------------

export const supportTicketKeys = {
  all: ["support-tickets"] as const,
  adminLists: () => [...supportTicketKeys.all, "admin-list"] as const,
  adminList: (filters: TicketListFilters) =>
    [...supportTicketKeys.adminLists(), filters] as const,
  userLists: () => [...supportTicketKeys.all, "user-list"] as const,
  userList: (filters: TicketListFilters) =>
    [...supportTicketKeys.userLists(), filters] as const,
  userTicket: (ticketId: string) =>
    [...supportTicketKeys.all, "user-ticket", ticketId] as const,
  adminTicket: (ticketId: string) =>
    [...supportTicketKeys.all, "admin-ticket", ticketId] as const,
  replies: (ticketId: string, isAdmin: boolean) =>
    [...supportTicketKeys.all, "replies", ticketId, isAdmin ? "admin" : "user"] as const,
  assignableMembers: (ticketId: string) =>
    [...supportTicketKeys.all, "assignable-members", ticketId] as const,
  attachments: (ticketId: string) =>
    [...supportTicketKeys.all, "attachments", ticketId] as const,
  macros: () => [...supportTicketKeys.all, "macros"] as const,
  departments: (isAdmin: boolean) =>
    [...supportTicketKeys.all, "departments", isAdmin ? "admin" : "user"] as const,
  guestTicket: (token: string) =>
    [...supportTicketKeys.all, "guest", token] as const,
  walletBalance: (userId: string) =>
    [...supportTicketKeys.all, "wallet-balance", userId] as const,
} as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function invalidateLists(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: supportTicketKeys.adminLists() });
  queryClient.invalidateQueries({ queryKey: supportTicketKeys.userLists() });
}

function invalidateTicketDetail(
  queryClient: ReturnType<typeof useQueryClient>,
  ticketId: string,
) {
  // Targeted invalidation for the open ticket's per-record caches. Invalidate
  // both the admin and user reply variants (key includes the "admin"/"user"
  // segment) so whichever view is mounted refetches.
  queryClient.invalidateQueries({
    queryKey: [...supportTicketKeys.all, "replies", ticketId],
  });
  queryClient.invalidateQueries({
    queryKey: supportTicketKeys.attachments(ticketId),
  });
  queryClient.invalidateQueries({
    queryKey: supportTicketKeys.assignableMembers(ticketId),
  });
  queryClient.invalidateQueries({
    queryKey: supportTicketKeys.userTicket(ticketId),
  });
  queryClient.invalidateQueries({
    queryKey: supportTicketKeys.adminTicket(ticketId),
  });
  // Lists also reflect ticket mutations (status, assignee, counts), so keep them fresh.
  invalidateLists(queryClient);
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function useAdminTickets(
  filters: TicketListFilters,
  options?: { refetchInterval?: number | false },
) {
  return useQuery({
    queryKey: supportTicketKeys.adminList(filters),
    queryFn: async (): Promise<TicketListResponse> => {
      const result = await supportTicketsService.listAdminTickets(filters);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    // Inbox opts in via the auto-refresh dropdown; default is manual-only.
    refetchInterval: options?.refetchInterval ?? false,
  });
}

/**
 * Customer ticket list. Filters/pagination are applied server-side using the
 * same vocabulary as the admin inbox, so `status: "active"` means the same set
 * of rows on both surfaces.
 */
export function useUserTickets(filters: TicketListFilters = {}) {
  return useQuery({
    queryKey: supportTicketKeys.userList(filters),
    queryFn: async (): Promise<TicketListResponse> => {
      const result = await supportTicketsService.listUserTickets(filters);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

/**
 * A single customer ticket, fetched directly rather than located inside the
 * list — the list is paginated and filtered, so it is not a reliable index.
 */
export function useUserTicket(ticketId: string | null | undefined) {
  return useQuery({
    queryKey: supportTicketKeys.userTicket(ticketId ?? ""),
    queryFn: async (): Promise<SupportTicket | null> => {
      if (!ticketId) return null;
      const result = await supportTicketsService.getUserTicket(ticketId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data ?? null;
    },
    enabled: !!ticketId,
    staleTime: 10_000,
  });
}

/**
 * Admin single-ticket fetch for deep links / tickets outside the current
 * inbox filter. Prefer list-cache rows when present (see AdminSupportView).
 */
export function useAdminTicket(ticketId: string | null | undefined) {
  return useQuery({
    queryKey: supportTicketKeys.adminTicket(ticketId ?? ""),
    queryFn: async (): Promise<SupportTicket | null> => {
      if (!ticketId) return null;
      const result = await supportTicketsService.getAdminTicket(ticketId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data ?? null;
    },
    enabled: !!ticketId,
    staleTime: 10_000,
  });
}

export function useTicketReplies(ticketId: string | null | undefined, isAdmin: boolean) {
  return useQuery({
    queryKey: supportTicketKeys.replies(ticketId ?? "", isAdmin),
    queryFn: async (): Promise<TicketMessage[]> => {
      if (!ticketId) return [];
      const result = await supportTicketsService.listReplies(ticketId, isAdmin);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    enabled: !!ticketId,
    staleTime: 10_000,
  });
}

export function useAssignableMembers(ticketId: string | null | undefined) {
  return useQuery({
    queryKey: supportTicketKeys.assignableMembers(ticketId ?? ""),
    queryFn: async (): Promise<AssignableMember[]> => {
      if (!ticketId) return [];
      const result = await supportTicketsService.listAssignableMembers(ticketId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    enabled: !!ticketId,
    staleTime: 60_000,
  });
}

export function useTicketAttachments(
  ticketId: string | null | undefined,
  isAdmin = false,
) {
  return useQuery({
    queryKey: supportTicketKeys.attachments(ticketId ?? ""),
    queryFn: async (): Promise<TicketAttachment[]> => {
      if (!ticketId) return [];
      const result = await supportTicketsService.listAttachments(ticketId, isAdmin);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    enabled: !!ticketId,
    staleTime: 30_000,
  });
}

export function useTicketMacros() {
  return useQuery({
    queryKey: supportTicketKeys.macros(),
    queryFn: async (): Promise<TicketMacro[]> => {
      const result = await supportTicketsService.listMacros();
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    staleTime: 30_000,
  });
}

export function useCreatorWalletBalance(userId: string | null | undefined) {
  return useQuery({
    queryKey: supportTicketKeys.walletBalance(userId ?? ""),
    queryFn: async (): Promise<number> => {
      if (!userId) return 0;
      const result = await supportTicketsService.getCreatorWalletBalance(userId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    enabled: !!userId,
    staleTime: 60_000,
    // Drop the balance from cache shortly after the detail sheet closes so a
    // customer's financial data doesn't linger in the browser-side store.
    gcTime: 30_000,
  });
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export function useSendReply(isAdmin: boolean) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      input,
    }: {
      ticketId: string;
      input: SendReplyInput;
    }) => {
      const result = await supportTicketsService.sendReply(ticketId, input, isAdmin);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { ticketId }) => {
      invalidateTicketDetail(queryClient, ticketId);
    },
  });
}

export function useUpdateTicketStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      status,
    }: {
      ticketId: string;
      status: TicketStatus;
    }) => {
      const result = await supportTicketsService.updateStatus(ticketId, status);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: () => {
      invalidateLists(queryClient);
    },
  });
}

export function useUpdatePriorityCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      input,
    }: {
      ticketId: string;
      input: UpdatePriorityCategoryInput;
    }) => {
      const result = await supportTicketsService.updatePriorityCategory(
        ticketId,
        input,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { ticketId }) => {
      invalidateTicketDetail(queryClient, ticketId);
    },
  });
}

export function useToggleEscalation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      escalated,
    }: {
      ticketId: string;
      escalated: boolean;
    }) => {
      const result = await supportTicketsService.toggleEscalation(
        ticketId,
        escalated,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: () => {
      invalidateLists(queryClient);
    },
  });
}

export function useToggleArchive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      archived,
    }: {
      ticketId: string;
      archived: boolean;
    }) => {
      const result = await supportTicketsService.toggleArchive(ticketId, archived);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, variables) => {
      invalidateTicketDetail(queryClient, variables.ticketId);
    },
  });
}

export function useAssignTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      assignedTo,
    }: {
      ticketId: string;
      assignedTo: string | null;
    }) => {
      const result = await supportTicketsService.assignTicket(ticketId, assignedTo);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, variables) => {
      invalidateTicketDetail(queryClient, variables.ticketId);
    },
  });
}

export function useDeleteTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ticketId: string) => {
      const result = await supportTicketsService.deleteTicket(ticketId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, ticketId) => {
      // Evict the per-ticket detail/replies/attachments caches so a stale view
      // of the deleted ticket can't be served from cache if the id is re-selected.
      invalidateTicketDetail(queryClient, ticketId);
    },
  });
}

export function useBulkStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: BulkStatusInput) => {
      const result = await supportTicketsService.bulkStatus(input);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as BulkResult;
    },
    onSuccess: () => {
      invalidateLists(queryClient);
    },
  });
}

export function useBulkAssign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: BulkAssignInput) => {
      const result = await supportTicketsService.bulkAssign(input);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as BulkResult;
    },
    onSuccess: () => {
      invalidateLists(queryClient);
    },
  });
}

export function useBulkArchive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketIds,
      archived,
    }: {
      ticketIds: string[];
      archived: boolean;
    }) => {
      const result = await supportTicketsService.bulkArchive(ticketIds, archived);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: () => {
      invalidateLists(queryClient);
    },
  });
}

export function useUploadAttachment(isAdmin = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      file,
      replyId,
    }: {
      ticketId: string;
      file: File;
      replyId?: string;
    }) => {
      const result = await supportTicketsService.uploadAttachment(
        ticketId,
        file,
        replyId,
        isAdmin,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { ticketId }) => {
      queryClient.invalidateQueries({
        queryKey: supportTicketKeys.attachments(ticketId),
      });
    },
  });
}

export function useDeleteAttachment(isAdmin = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      attachmentId,
    }: {
      ticketId: string;
      attachmentId: string;
    }) => {
      const result = await supportTicketsService.deleteAttachment(
        ticketId,
        attachmentId,
        isAdmin,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { ticketId }) => {
      queryClient.invalidateQueries({
        queryKey: supportTicketKeys.attachments(ticketId),
      });
    },
  });
}

export function useSaveMacro() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveMacroInput & { id?: string | null }) => {
      const result = await supportTicketsService.saveMacro(input);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as TicketMacro;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: supportTicketKeys.macros() });
    },
  });
}

export function useDeleteMacro() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (macroId: string) => {
      const result = await supportTicketsService.deleteMacro(macroId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: supportTicketKeys.macros() });
    },
  });
}

export function useTicketDepartments(isAdmin = false) {
  return useQuery({
    queryKey: supportTicketKeys.departments(isAdmin),
    queryFn: async (): Promise<TicketDepartment[]> => {
      const result = await supportTicketsService.listDepartments(isAdmin);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data ?? [];
    },
    staleTime: 30_000,
  });
}

export function useSaveDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id?: string | null;
      name: string;
      description?: string | null;
      is_active?: boolean;
      display_order?: number;
    }) => {
      const result = await supportTicketsService.saveDepartment(input);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as TicketDepartment;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [...supportTicketKeys.all, "departments"],
      });
      invalidateLists(queryClient);
    },
  });
}

export function useDeleteDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (departmentId: string) => {
      const result = await supportTicketsService.deleteDepartment(departmentId);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [...supportTicketKeys.all, "departments"],
      });
      invalidateLists(queryClient);
    },
  });
}

export function useMarkReplyPrivate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      replyId,
    }: {
      ticketId: string;
      replyId: string;
    }) => {
      const result = await supportTicketsService.markReplyPrivate(
        ticketId,
        replyId,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as TicketMessage;
    },
    onSuccess: (_data, { ticketId }) => {
      invalidateTicketDetail(queryClient, ticketId);
    },
  });
}

export function useSubmitSatisfaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      score,
      comment,
    }: {
      ticketId: string;
      score: number;
      comment?: string;
    }) => {
      const result = await supportTicketsService.submitSatisfaction(
        ticketId,
        score,
        comment,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { ticketId }) => {
      invalidateTicketDetail(queryClient, ticketId);
    },
  });
}

export function useGuestTicket(token: string | null | undefined) {
  return useQuery({
    queryKey: supportTicketKeys.guestTicket(token ?? ""),
    queryFn: async (): Promise<{
      ticket: SupportTicket;
      replies: TicketMessage[];
    } | null> => {
      if (!token) return null;
      const result = await supportTicketsService.getGuestTicket(token);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data ?? null;
    },
    enabled: !!token,
    staleTime: 10_000,
    retry: false,
  });
}

export function useGuestReply() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      token,
      message,
    }: {
      token: string;
      message: string;
    }) => {
      const result = await supportTicketsService.replyGuestTicket(
        token,
        message,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as TicketMessage;
    },
    onSuccess: (_data, { token }) => {
      queryClient.invalidateQueries({
        queryKey: supportTicketKeys.guestTicket(token),
      });
    },
  });
}

export function useGuestSatisfaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      token,
      score,
      comment,
    }: {
      token: string;
      score: number;
      comment?: string;
    }) => {
      const result = await supportTicketsService.submitGuestSatisfaction(
        token,
        score,
        comment,
      );
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { token }) => {
      queryClient.invalidateQueries({
        queryKey: supportTicketKeys.guestTicket(token),
      });
    },
  });
}

export function useCreateTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateTicketInput) => {
      const result = await supportTicketsService.createTicket(input);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data as SupportTicket;
    },
    onSuccess: () => {
      invalidateLists(queryClient);
    },
  });
}

export function useRequestReopen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      message,
    }: {
      ticketId: string;
      message?: string;
    }) => {
      const result = await supportTicketsService.requestReopen(ticketId, message);
      if (!result.success) {
        throw new Error(result.error);
      }
      return result.data;
    },
    onSuccess: (_data, { ticketId }) => {
      invalidateTicketDetail(queryClient, ticketId);
    },
  });
}

// Re-export the sort type for convenience in components.
export type { TicketSort, TicketListFilters };
