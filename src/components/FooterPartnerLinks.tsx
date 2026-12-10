import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

const partnerLinks = [
  { label: "Orca IDE", href: "https://www.onorca.dev" },
];

const resourceLinks = [
  { label: "Documentation", href: "/docs" },
];

const badgeClassName =
  "inline-flex items-center rounded-none border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 hover:text-primary";

interface FooterPartnerLinksProps {
  className?: string;
}

export default function FooterPartnerLinks({ className }: FooterPartnerLinksProps) {
  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-2", className)}>
      <div className="inline-flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Built with</span>
        {partnerLinks.map((link) => (
          <a
            key={link.label}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className={badgeClassName}
          >
            {link.label}
          </a>
        ))}
      </div>

      <span className="text-xs text-muted-foreground/70">|</span>

      <div className="inline-flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Our</span>
        {resourceLinks.map((link) => (
          <Link key={link.label} to={link.href} className={badgeClassName}>
            {link.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
