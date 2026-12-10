/**
 * Shared formatters + class maps for the command palette.
 *
 * Extracted verbatim from the previous inline AppLayout implementation so the
 * palette rows and preview pane agree on status colors and date/number formats.
 */
import { formatBillingAmount as formatCurrencyDisplay } from "@/lib/formatters";

export const formatRelativeTime = (input: string | number | null | undefined): string => {
  if (!input) return "—";
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return "—";

  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(days / 365);
  return `${years}y ago`;
};

export const formatCurrencyValue = (value: number, currency = "USD"): string => {
  try {
    return formatCurrencyDisplay(value, { currency });
  } catch (error) {
    console.warn("Currency formatting failed", error);
    return Number.isFinite(value) ? value.toFixed(6) : "—";
  }
};

export const toTitleCase = (value: string): string =>
  value
    .split(/[_\s]+/u)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

export const TICKET_STATUS_CLASSES: Record<string, string> = {
  open: "border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  in_progress:
    "border border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  resolved:
    "border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  closed: "border border-muted-foreground/20 bg-muted text-muted-foreground",
};

export const TICKET_PRIORITY_CLASSES: Record<string, string> = {
  low: "border border-muted-foreground/20 bg-muted text-muted-foreground",
  medium:
    "border border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400",
  high: "border border-orange-500/25 bg-orange-500/10 text-orange-600 dark:text-orange-400",
  urgent:
    "border border-red-500/25 bg-red-500/10 text-red-600 dark:text-red-400",
};

export const getTicketStatusClass = (status: string): string =>
  TICKET_STATUS_CLASSES[status] ||
  "border border-muted-foreground/20 bg-muted text-muted-foreground";

export const getTicketPriorityClass = (priority: string): string =>
  TICKET_PRIORITY_CLASSES[priority] ||
  "border border-muted-foreground/20 bg-muted text-muted-foreground";

export const formatTicketStatusLabel = (status: string): string =>
  toTitleCase(status || "Pending");

export const formatTicketPriorityLabel = (priority: string): string =>
  toTitleCase(priority || "Normal");

export const formatRoleLabel = (role: string): string => toTitleCase(role || "User");

/** VPS status color class — mirrors the previous AppLayout helper exactly. */
export const getVpsStatusColor = (status: string): string => {
  switch (status) {
    case "running":
      return "text-green-600 bg-green-100 dark:text-green-400 dark:bg-green-900/20";
    case "stopped":
      return "text-muted-foreground bg-gray-100 dark:bg-gray-800";
    case "provisioning":
      return "text-blue-600 bg-blue-100 dark:text-blue-400 dark:bg-blue-900/20";
    case "rebooting":
      return "text-yellow-600 bg-yellow-100 dark:text-yellow-400 dark:bg-yellow-900/20";
    case "error":
      return "text-red-600 bg-red-100 dark:text-red-400 dark:bg-red-900/20";
    default:
      return "text-muted-foreground bg-gray-100 dark:bg-gray-800";
  }
};
