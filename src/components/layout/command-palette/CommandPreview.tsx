/**
 * Right-hand preview pane for the command palette (7ovr search-5 style).
 *
 * Rendered for the currently active cmdk item (tracked via useCommandState).
 * Hidden below `sm` by the parent grid; mobile uses a single-column list.
 *
 * Layout: type + Open header → breadcrumb → large title → badges → body → meta.
 * Surface is always filled (fixed-height parent + solid muted wash) so the
 * page never shows through the right column.
 */
import { ArrowUpRight, CornerDownLeft } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CommandPaletteItem } from "./types";
import {
  formatCurrencyValue,
  formatRelativeTime,
  formatRoleLabel,
  formatTicketPriorityLabel,
  formatTicketStatusLabel,
  getTicketPriorityClass,
  getTicketStatusClass,
  getVpsStatusColor,
  toTitleCase,
} from "./commandHelpers";

interface CommandPreviewProps {
  item: CommandPaletteItem | undefined;
}

function typeLabel(item: CommandPaletteItem): string {
  switch (item.type) {
    case "admin-user":
      return "User";
    case "doc":
      return "Document";
    case "faq":
      return "FAQ";
    case "blog":
      return "Blog";
    case "vps":
      return "VPS";
    default:
      return toTitleCase(item.type);
  }
}

function openVerb(item: CommandPaletteItem): string {
  const verbByType: Partial<Record<CommandPaletteItem["type"], string>> = {
    vps: "Open instance",
    invoice: "View invoice",
    ticket: "Open ticket",
    user: "View profile",
    "admin-user": "View profile",
    navigation: "Open page",
    action: "Run action",
    doc: "Read article",
    faq: "Read answer",
    blog: "Read post",
    recent: "Open",
  };
  return verbByType[item.type] ?? "Open";
}

/** Soft grid wash — decorative only, matches search-5 empty-space texture. */
function PreviewGridBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 opacity-[0.35]"
      style={{
        backgroundImage: `
          linear-gradient(to right, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px),
          linear-gradient(to bottom, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px)
        `,
        backgroundSize: "24px 24px",
        maskImage: "linear-gradient(to bottom, transparent 0%, black 45%, black 100%)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 45%, black 100%)",
      }}
    />
  );
}

function PathCrumb({ href }: { href: string }) {
  const parts = href.split("/").filter(Boolean);
  if (parts.length === 0) {
    return (
      <p className="font-mono text-[11px] text-muted-foreground">/</p>
    );
  }
  return (
    <p className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
      {parts.map((part, i) => (
        <span key={`${part}-${i}`} className="inline-flex items-center gap-1">
          {i > 0 ? <span className="text-muted-foreground/60">/</span> : null}
          <span className="truncate max-w-[9rem]">{part}</span>
        </span>
      ))}
    </p>
  );
}

function EmptyPreview() {
  return (
    <div
      className="relative hidden h-full min-h-0 flex-col items-center justify-center gap-2 overflow-hidden border-l border-border bg-muted/30 p-6 text-center sm:flex"
      aria-label="Command preview"
    >
      <PreviewGridBackdrop />
      <CornerDownLeft className="relative size-5 text-muted-foreground/60" aria-hidden="true" />
      <p className="relative text-xs text-muted-foreground">
        Select an item to preview its details here.
      </p>
    </div>
  );
}

export function CommandPreview({ item }: CommandPreviewProps) {
  if (!item) return <EmptyPreview />;
  const Icon = item.icon;

  return (
    <aside
      className="relative hidden h-full min-h-0 flex-col overflow-hidden border-l border-border bg-muted/30 sm:flex"
      aria-label="Command preview"
    >
      <PreviewGridBackdrop />

      {/* Header: type + Open (search-5) */}
      <div className="relative flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {typeLabel(item)}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            item.onSelect();
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Open
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-3">
          {/* Icon + title */}
          <div className="flex items-start gap-2.5">
            <Icon
              className="mt-0.5 size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              {item.href ? <PathCrumb href={item.href} /> : null}
              <h3 className="text-base font-medium leading-snug text-foreground">
                {item.label}
              </h3>
            </div>
          </div>

          <PreviewMeta item={item} />
          <PreviewBody item={item} />
        </div>
      </div>

      {/* Bottom affordance */}
      <div className="relative mt-auto flex shrink-0 items-center justify-between border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
        <span>{openVerb(item)}</span>
        <kbd className="border border-border bg-background/60 px-1.5 py-0.5 font-sans text-[10px]">
          ↵
        </kbd>
      </div>
    </aside>
  );
}

function PreviewMeta({ item }: { item: CommandPaletteItem }) {
  switch (item.type) {
    case "vps":
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "px-1.5 py-0.5 text-[10px] font-medium",
              getVpsStatusColor(item.status),
            )}
          >
            {item.status}
          </span>
          {item.planType ? (
            <Badge variant="outline" className="px-1.5 py-0.5 text-[10px]">
              {item.planType}
            </Badge>
          ) : null}
        </div>
      );
    case "ticket":
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            className={cn("px-1.5 py-0.5 text-[10px]", getTicketStatusClass(item.status))}
          >
            {formatTicketStatusLabel(item.status)}
          </Badge>
          <Badge
            variant="outline"
            className={cn("px-1.5 py-0.5 text-[10px]", getTicketPriorityClass(item.priority))}
          >
            {formatTicketPriorityLabel(item.priority)}
          </Badge>
        </div>
      );
    case "user":
    case "admin-user":
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            className="border-muted-foreground/25 px-1.5 py-0.5 text-[10px] text-muted-foreground"
          >
            {formatRoleLabel(item.role)}
          </Badge>
        </div>
      );
    case "doc":
    case "faq":
    case "blog":
      return item.description ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="px-1.5 py-0.5 text-[10px]">
            {item.description}
          </Badge>
        </div>
      ) : null;
    case "navigation":
    case "action":
      return item.shortcut ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <kbd className="border border-border bg-background/50 px-1.5 py-0.5 font-sans text-[10px] text-muted-foreground">
            {item.shortcut}
          </kbd>
        </div>
      ) : null;
    default:
      return null;
  }
}

function PreviewBody({ item }: { item: CommandPaletteItem }) {
  switch (item.type) {
    case "navigation":
    case "action":
      return (
        <div className="space-y-2 text-sm text-muted-foreground">
          {item.description ? (
            <p className="leading-relaxed">{item.description}</p>
          ) : (
            <p className="leading-relaxed">
              {item.type === "action"
                ? "Run this action from the command palette."
                : "Jump to this page in the portal."}
            </p>
          )}
          {item.href ? (
            <p className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground/90">
              <ArrowUpRight className="size-3" aria-hidden="true" />
              {item.href}
            </p>
          ) : null}
        </div>
      );
    case "vps":
      return (
        <dl className="space-y-2 text-sm">
          {item.ipv4 ? (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">IPv4</dt>
              <dd className="font-mono text-xs text-foreground">{item.ipv4}</dd>
            </div>
          ) : null}
          {item.regionLabel ? (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Region</dt>
              <dd className="text-xs text-foreground">{item.regionLabel}</dd>
            </div>
          ) : null}
        </dl>
      );
    case "invoice":
      return (
        <dl className="space-y-2 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Invoice</dt>
            <dd className="text-xs text-foreground">
              {item.invoiceNumber ? `#${item.invoiceNumber}` : item.id}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Total</dt>
            <dd className="text-xs font-medium text-foreground">
              {formatCurrencyValue(item.totalAmount, item.currency)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Issued</dt>
            <dd className="text-xs text-foreground">{formatRelativeTime(item.createdAt)}</dd>
          </div>
        </dl>
      );
    case "ticket":
      return (
        <div className="space-y-2 text-sm">
          <p className="leading-relaxed text-muted-foreground line-clamp-6">{item.subject}</p>
          <p className="text-[11px] text-muted-foreground">
            Updated {formatRelativeTime(item.createdAt)}
          </p>
        </div>
      );
    case "user":
    case "admin-user":
      return (
        <dl className="space-y-2 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Name</dt>
            <dd className="truncate text-xs text-foreground">{item.name || item.email}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Email</dt>
            <dd className="truncate text-xs text-foreground">{item.email}</dd>
          </div>
        </dl>
      );
    case "doc":
    case "faq":
    case "blog":
      return (
        <div className="space-y-2 text-sm text-muted-foreground">
          {item.snippet ? (
            <p className="leading-relaxed line-clamp-8 whitespace-pre-wrap">{item.snippet}</p>
          ) : (
            <p className="leading-relaxed">Open to read the full content.</p>
          )}
        </div>
      );
    case "recent":
      return (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p className="inline-flex items-center gap-1 font-mono text-[11px]">
            <ArrowUpRight className="size-3" aria-hidden="true" />
            {item.href}
          </p>
          <p className="text-[11px]">Visited {formatRelativeTime(item.timestamp)}</p>
        </div>
      );
    default:
      return null;
  }
}
