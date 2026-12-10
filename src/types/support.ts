export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type TicketPriority = "low" | "medium" | "high" | "urgent";
export type TicketCategory = "technical" | "billing" | "general" | "feature_request";

export interface TicketCreator {
  id: string;
  name: string | null;
  email: string | null;
  displayName: string;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  sender_type: "user" | "admin";
  sender_user_id?: string;
  sender_name: string;
  message: string;
  created_at: string;
  /** Private staff note -- never present/true in customer-facing responses. */
  is_internal?: boolean;
}

export interface TicketAssignee {
  id: string;
  name: string | null;
  email: string | null;
}

export interface TicketAttachment {
  id: string;
  ticket_id: string;
  reply_id?: string | null;
  file_name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  created_at: string;
  uploaded_by_name?: string | null;
  uploaded_by_email?: string | null;
  /** Content MD5 hash for integrity/dedup. */
  md5?: string | null;
}

export interface TicketDepartment {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  is_active: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
  ticket_count?: number;
}

export interface TicketListMetrics {
  avg_first_response_seconds: number | null;
  avg_first_response_sample: number;
  avg_first_response_label: string | null;
}

export interface TicketMacro {
  id: string;
  title: string;
  body: string;
  category: string | null;
  created_by: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupportTicket {
  id: string;
  subject: string;
  description?: string; // Some API responses might map message to description
  message?: string; // Admin view uses message
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory | string;
  created_at: string;
  updated_at: string;
  has_staff_reply?: boolean;
  vps_id?: string;
  vps_label?: string;
  /** Snapshot from ticket creation (may be null for older rows) */
  vps_ip_snapshot?: string | null;
  hosting_subscription_id?: string;
  /** Whether the linked hosting subscription is currently active */
  hosting_subscription_is_active?: boolean;
  /** Whether the linked hosting plan is currently active */
  hosting_plan_is_active?: boolean;
  hosting_domain_snapshot?: string | null;
  hosting_plan_name_snapshot?: string | null;
  /** Display domain: snapshot first, then live subscription */
  hosting_domain?: string | null;
  /** Display plan name: snapshot first, then live catalog */
  hosting_plan_name?: string | null;
  platform_server_id?: string;
  platform_server_label?: string | null;
  platform_server_ipv4?: string | null;
  platform_plan_name?: string | null;
  platform_server_label_snapshot?: string | null;
  platform_server_ipv4_snapshot?: string | null;
  platform_plan_name_snapshot?: string | null;
  messages: TicketMessage[];
  attachments?: TicketAttachment[];

  // Admin specific fields
  organization_id?: string;
  organization_name?: string;
  organization_slug?: string;
  created_by?: string;
  creator?: TicketCreator;
  assigned_to?: string | null;
  assignee?: TicketAssignee;

  // SLA tracking (nullable, admin dashboard only)
  due_by?: string | null;
  first_responded_at?: string | null;
  resolved_at?: string | null;
  /** Set when status becomes closed; cleared on reopen. Pairs with resolved_at. */
  closed_at?: string | null;
  /** Last time a terminal ticket returned to an active status. */
  reopened_at?: string | null;
  /** How many times this ticket came back from resolved/closed. */
  reopen_count?: number;

  // Escalation flag, distinct from priority
  escalated?: boolean;
  escalated_at?: string | null;

  // Soft-delete/archive
  archived_at?: string | null;

  department_id?: string | null;
  department_name?: string | null;
  department_slug?: string | null;

  csat_score?: number | null;
  csat_comment?: string | null;
  csat_submitted_at?: string | null;
  /** Admin-only computed email-return URL. Never the raw token. */
  guest_access_url?: string | null;
}

export const REOPEN_REQUEST_PREFIX = "[REOPEN_REQUEST]";

export const isReopenRequestMessage = (message: string): boolean =>
  typeof message === "string" && message.startsWith(REOPEN_REQUEST_PREFIX);

export const formatTicketMessage = (message: string): string =>
  isReopenRequestMessage(message)
    ? message.replace(REOPEN_REQUEST_PREFIX, "").trim()
    : message;
