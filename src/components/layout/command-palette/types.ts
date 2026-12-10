import type { LucideIcon } from "lucide-react";

export type CommandItemType =
  | "navigation"
  | "vps"
  | "invoice"
  | "ticket"
  | "user"
  | "admin-user"
  | "action"
  | "doc"
  | "faq"
  | "blog"
  | "recent";

interface BaseCommandItem {
  /** Stable unique id within a single render pass. */
  id: string;
  type: CommandItemType;
  /** Primary label shown in the row. */
  label: string;
  /** Composite value cmdk matches on (label + extra metadata). */
  value: string;
  /** Invoked on Enter / click. */
  onSelect: () => void;
  icon: LucideIcon;
  /** Optional one-line description (used by navigation + knowledge items). */
  description?: string;
  /** Display shortcut for the row (e.g. ⌥V). */
  shortcut?: string;
  /** Internal key combo handled by the Alt+letter listener. */
  shortcutKey?: string;
  requiresShift?: boolean;
  requiresAlt?: boolean;
  /** Destination href, used by recent-items recording. */
  href?: string;
}

export interface NavigationItem extends BaseCommandItem {
  type: "navigation";
}

export interface VpsItem extends BaseCommandItem {
  type: "vps";
  status: string;
  ipv4: string;
  regionLabel?: string;
  planType?: string;
}

export interface InvoiceItem extends BaseCommandItem {
  type: "invoice";
  invoiceNumber: string | null;
  totalAmount: number;
  currency: string;
  createdAt: string;
}

export interface TicketItem extends BaseCommandItem {
  type: "ticket";
  subject: string;
  status: string;
  priority: string;
  createdAt: string;
}

export interface UserItem extends BaseCommandItem {
  type: "user" | "admin-user";
  name: string;
  email: string;
  role: string;
}

export interface ActionItem extends BaseCommandItem {
  type: "action";
}

export interface KnowledgeItem extends BaseCommandItem {
  type: "doc" | "faq" | "blog";
  snippet?: string;
  href: string;
}

export interface RecentItem extends BaseCommandItem {
  type: "recent";
  timestamp: number;
}

export type CommandPaletteItem =
  | NavigationItem
  | VpsItem
  | InvoiceItem
  | TicketItem
  | UserItem
  | ActionItem
  | KnowledgeItem
  | RecentItem;

export interface CommandPaletteGroup {
  heading: string;
  items: CommandPaletteItem[];
}
