import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { PageHero, type PageHeroCta } from "@/components/layouts/PageHero";
import { cn } from "@/lib/utils";

export interface AdminPageProps {
  /** Description-led lead strip (title lives in the admin shell chrome). */
  description?: ReactNode;
  /** Optional faint category badge — prefer omitting; chrome already scopes the section. */
  badge?: { text: string; icon?: LucideIcon };
  cta?: PageHeroCta;
  /** Toolbar row below the hero (filters, actions). */
  toolbar?: ReactNode;
  decoration?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Stretch to fill the admin content pane (support inbox, etc.). */
  fill?: boolean;
}

/**
 * Standard admin section frame. Page title comes from the admin shell;
 * this block carries description + optional CTA/toolbar, then content.
 */
export function AdminPage({
  description,
  badge,
  cta,
  toolbar,
  decoration,
  footer,
  children,
  className,
  fill = false,
}: AdminPageProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 w-full max-w-full flex-col gap-6",
        fill && "min-h-0 flex-1",
        className,
      )}
    >
      {(description || badge || cta || footer || decoration) && (
        <PageHero
          badge={badge}
          description={description}
          cta={cta}
          footer={footer}
          decoration={decoration}
        />
      )}
      {toolbar ? <div className="flex flex-wrap items-center gap-3">{toolbar}</div> : null}
      <div className={cn("min-w-0 w-full", fill && "flex min-h-0 flex-1 flex-col")}>{children}</div>
    </div>
  );
}

export default AdminPage;
