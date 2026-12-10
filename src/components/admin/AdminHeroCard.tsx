import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface AdminHeroCardProps {
  badge: string;
  badgeIcon?: LucideIcon;
  title: string;
  description: string;
  decorativeIcon?: LucideIcon;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function AdminHeroCard({
  badge,
  badgeIcon: BadgeIcon,
  title,
  description,
  decorativeIcon: DecorativeIcon,
  children,
  actions,
  className,
}: AdminHeroCardProps) {
  return (
    <div
      className={cn(
        "relative mb-6 overflow-hidden rounded-xl border border-border border-l-2 border-l-primary/40 bg-card p-6 md:p-8",
        className
      )}
    >
      <div className="relative z-10">
        <Badge variant="secondary" className="mb-3 text-xs uppercase tracking-wide">
          {BadgeIcon ? <BadgeIcon className="mr-1.5 h-3 w-3" /> : null}
          {badge}
        </Badge>
        <h2 className="text-3xl font-bold tracking-tight md:text-4xl">{title}</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{description}</p>
        {actions ? <div className="mt-4 flex flex-wrap gap-2">{actions}</div> : null}
        {children}
      </div>
      {DecorativeIcon ? (
        <DecorativeIcon
          aria-hidden
          className="pointer-events-none absolute -right-4 -bottom-4 size-28 text-muted-foreground/10"
        />
      ) : null}
    </div>
  );
}

export default AdminHeroCard;
